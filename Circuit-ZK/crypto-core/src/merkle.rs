use ark_bn254::Fr;
use ark_ff::Zero;

use crate::hash::hash_field_pair;
use crate::primitives::{encode_canonical_fr, ensure_valid_leaf_set, parse_canonical_fr};
use crate::{CIRCUIT_MERKLE_DEPTH, FR_BYTES, MAX_VOTERS};

/// Precomputes the hash of an all-zero subtree at each depth.
///
/// `zero_hashes[0]` = `Fr::zero()` (an empty leaf).
/// `zero_hashes[i]` = `Poseidon2(zero_hashes[i-1], zero_hashes[i-1])`.
///
/// This lets `merkle_root` and `merkle_path` materialise only the active
/// (non-zero) prefix of the leaf array instead of a 2^DEPTH-long vector.
fn build_merkle_zero_hashes() -> [Fr; CIRCUIT_MERKLE_DEPTH + 1] {
    let mut z = [Fr::zero(); CIRCUIT_MERKLE_DEPTH + 1];
    for i in 1..=CIRCUIT_MERKLE_DEPTH {
        z[i] = hash_field_pair(z[i - 1], z[i - 1]);
    }
    z
}

pub(crate) struct Merkle {
    levels: Vec<Vec<Fr>>,
    root: Fr,
    zero_hashes: [Fr; CIRCUIT_MERKLE_DEPTH + 1],
}

impl Merkle {
    pub(crate) fn new(commitments_flat: &[u8]) -> Result<Self, String> {
        if !commitments_flat.len().is_multiple_of(FR_BYTES) {
            return Err("commitments byte length must be a multiple of 32".into());
        }
        let mut leaves = Vec::with_capacity(commitments_flat.len() / FR_BYTES);
        for (index, chunk) in commitments_flat.chunks_exact(FR_BYTES).enumerate() {
            leaves.push(parse_canonical_fr(
                chunk,
                &format!("commitments_flat[{index}]"),
            )?);
        }
        Self::try_from_leaves(leaves)
    }

    pub(crate) fn try_from_leaves(leaves: Vec<Fr>) -> Result<Self, String> {
        ensure_valid_leaf_set(&leaves)?;
        let zero_hashes = build_merkle_zero_hashes();
        let levels = build_merkle_levels(leaves, &zero_hashes);
        let root = levels
            .last()
            .and_then(|level| level.first())
            .copied()
            .unwrap_or(zero_hashes[CIRCUIT_MERKLE_DEPTH]);
        Ok(Self {
            levels,
            root,
            zero_hashes,
        })
    }

    pub(crate) fn root_fr(&self) -> Fr {
        self.root
    }

    pub(crate) fn root(&self) -> Vec<u8> {
        encode_canonical_fr(self.root_fr()).to_vec()
    }

    pub(crate) fn leaf(&self, index: usize) -> Option<&Fr> {
        self.levels.first().and_then(|level| level.get(index))
    }

    pub(crate) fn membership_path(&self, index: usize) -> Result<(Vec<Fr>, Vec<u8>), String> {
        let leaves = self
            .levels
            .first()
            .ok_or_else(|| "merkle tree has no leaves".to_owned())?;
        if index >= leaves.len() {
            return Err("leaf_index out of range".into());
        }
        if leaves.len() > MAX_VOTERS {
            return Err(format!(
                "too many commitments: got {}, MAX_VOTERS={MAX_VOTERS}",
                leaves.len()
            ));
        }

        let mut siblings = Vec::with_capacity(CIRCUIT_MERKLE_DEPTH);
        let mut dirs = Vec::with_capacity(CIRCUIT_MERKLE_DEPTH);
        let mut idx = index;

        for (depth, level) in self.levels.iter().take(CIRCUIT_MERKLE_DEPTH).enumerate() {
            let zero_this = self.zero_hashes[depth];
            let dir = u8::from(!idx.is_multiple_of(2));
            let sib_idx = if dir == 0 { idx + 1 } else { idx - 1 };

            let sib = level.get(sib_idx).copied().unwrap_or(zero_this);
            siblings.push(sib);
            dirs.push(dir);
            idx >>= 1;
        }

        Ok((siblings, dirs))
    }

    pub(crate) fn leaf_count(&self) -> u32 {
        self.levels.first().map_or(0, |level| level.len() as u32)
    }
}

fn build_merkle_levels(
    leaves: Vec<Fr>,
    zero_hashes: &[Fr; CIRCUIT_MERKLE_DEPTH + 1],
) -> Vec<Vec<Fr>> {
    let mut levels = Vec::with_capacity(CIRCUIT_MERKLE_DEPTH + 1);
    levels.push(leaves);

    for &zero_this in zero_hashes.iter().take(CIRCUIT_MERKLE_DEPTH) {
        let level = &levels[levels.len() - 1];
        let mut next = Vec::with_capacity(level.len().div_ceil(2));
        let mut i = 0;
        while i < level.len() {
            let left = level[i];
            let right = if i + 1 < level.len() {
                level[i + 1]
            } else {
                zero_this
            };
            next.push(hash_field_pair(left, right));
            i += 2;
        }
        levels.push(next);
    }

    levels
}

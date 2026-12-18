use ark_bn254::Fr;
use ark_ff::{Field, One, UniformRand, Zero};
use rand::rngs::OsRng;
use std::ops::Neg;

use crate::dkg::{point_mul, BjjScalar};
use crate::primitives::{
    encode_canonical_fr, ensure_distinct_field_elements, BjjPoint, BjjPublicKey,
};
use crate::VOTES_PER_VOTER;

/// One `ElGamal` ciphertext encrypting a single binary 0/1 vote.
#[derive(Clone, Debug)]
pub struct ElGamalCiphertext {
    /// R = r * G  (the randomisation point)
    r: BjjPoint,
    /// C = r * `PK_tally` + v * G  (the masked vote)
    c: BjjPoint,
}

impl ElGamalCiphertext {
    pub(crate) fn try_new(r: (Fr, Fr), c: (Fr, Fr), label: &str) -> Result<Self, String> {
        let randomization = BjjPoint::from_tuple(r);
        randomization.validate(&format!("{label}.R"))?;
        let masked = BjjPoint::from_tuple(c);
        masked.validate(&format!("{label}.C"))?;
        Ok(Self {
            r: randomization,
            c: masked,
        })
    }

    pub(crate) fn identity() -> Self {
        let identity = BjjPoint::identity();
        Self {
            r: identity,
            c: identity,
        }
    }

    pub(crate) fn randomization_point(&self) -> (Fr, Fr) {
        self.r.to_tuple()
    }

    pub(crate) fn masked_point(&self) -> (Fr, Fr) {
        self.c.to_tuple()
    }

    pub(crate) fn add(&self, other: &Self) -> Self {
        Self {
            r: self.r.add(other.r),
            c: self.c.add(other.c),
        }
    }

    pub(crate) fn append_bytes(&self, out: &mut Vec<u8>) {
        let r = self.randomization_point();
        let c = self.masked_point();
        out.extend_from_slice(&encode_canonical_fr(r.0));
        out.extend_from_slice(&encode_canonical_fr(r.1));
        out.extend_from_slice(&encode_canonical_fr(c.0));
        out.extend_from_slice(&encode_canonical_fr(c.1));
    }

    pub(crate) fn append_public_inputs(&self, out: &mut Vec<Fr>) {
        let r = self.randomization_point();
        let c = self.masked_point();
        out.push(r.0);
        out.push(r.1);
        out.push(c.0);
        out.push(c.1);
    }
}

/// Splits `sk` into `n` Shamir shares with reconstruction threshold `t`.
///
/// Returns `(x_i, y_i)` pairs where `x_i = i + 1` (1-indexed, public) and
/// `y_i = f(x_i)` (secret share). `f` is a random degree-(t-1) polynomial
/// with `f(0) = sk`.
///
/// # Errors
///
/// Returns an error when the threshold is zero or greater than the share count.
pub fn shamir_split(sk: Fr, t: usize, n: usize) -> Result<Vec<(Fr, Fr)>, String> {
    if t == 0 || t > n {
        return Err(format!("invalid threshold: t={t}, n={n}"));
    }
    let mut coeffs = vec![sk];
    for _ in 1..t {
        coeffs.push(Fr::rand(&mut OsRng));
    }
    Ok((1..=n)
        .map(|i| {
            let x = Fr::from(i as u64);
            let y = coeffs
                .iter()
                .enumerate()
                .fold(Fr::zero(), |acc, (j, c)| acc + *c * x.pow([j as u64]));
            (x, y)
        })
        .collect())
}

/// Reconstructs `sk = f(0)` from any `t` shares via Lagrange interpolation.
///
/// # Errors
///
/// Returns an error when `shares` is empty or contains duplicate x-coordinates.
pub fn shamir_reconstruct(shares: &[(Fr, Fr)]) -> Result<Fr, String> {
    if shares.is_empty() {
        return Err("shares cannot be empty".into());
    }
    let xs: Vec<Fr> = shares.iter().map(|(x, _)| *x).collect();
    ensure_distinct_field_elements(&xs, "shares")?;
    shares
        .iter()
        .enumerate()
        .try_fold(Fr::zero(), |acc, (i, (xi, yi))| {
            let lambda = shares
                .iter()
                .enumerate()
                .filter(|(j, _)| *j != i)
                .try_fold(Fr::one(), |lam, (_, (xj, _))| {
                    let num = xj.neg();
                    let den = (*xi - xj)
                        .inverse()
                        .ok_or_else(|| "shares contains duplicate field elements".to_string())?;
                    Ok::<_, String>(lam * num * den)
                })?;
            Ok(acc + lambda * yi)
        })
}

/// Computes Lagrange coefficients `λ_i` evaluated at `x = 0`.
///
/// `xs` = x-coordinates of participating authorities (e.g. `Fr::from(auth_index + 1)`).
/// Returns one `λ_i` per entry — these are the scalars the Solidity contract
/// passes to `BJJ.scalarMul` when combining partial decryptions.
///
/// # Errors
///
/// Returns an error when `xs` is empty or contains duplicate field elements.
pub fn shamir_lagrange_coeffs(xs: &[Fr]) -> Result<Vec<Fr>, String> {
    if xs.is_empty() {
        return Err("lagrange xs cannot be empty".into());
    }
    ensure_distinct_field_elements(xs, "lagrange xs")?;
    xs.iter()
        .enumerate()
        .map(|(i, xi)| {
            xs.iter()
                .enumerate()
                .filter(|(j, _)| *j != i)
                .try_fold(Fr::one(), |acc, (_, xj)| {
                    let num = xj.neg();
                    let den = (*xi - xj).inverse().ok_or_else(|| {
                        "lagrange xs contains duplicate field elements".to_string()
                    })?;
                    Ok::<_, String>(acc * num * den)
                })
        })
        .collect()
}

/// Lagrange coefficients for combining partial decryptions.
///
/// MUST be computed in the Baby JubJub subgroup scalar field (`BjjScalar`):
/// the partial decryptions are points on the BJJ subgroup, so the modular
/// inverse used during interpolation has to be taken modulo the subgroup
/// order. Using BN254 `Fr` here silently produces coefficients that, when
/// applied as scalars to BJJ points, do not equal `sk_tally · R`.
pub fn shamir_lagrange_coeffs_bjj(xs: &[BjjScalar]) -> Result<Vec<BjjScalar>, String> {
    if xs.is_empty() {
        return Err("lagrange xs cannot be empty".into());
    }
    for (i, xi) in xs.iter().enumerate() {
        for xj in xs.iter().skip(i + 1) {
            if xi == xj {
                return Err("lagrange xs contains duplicate field elements".into());
            }
        }
    }
    xs.iter()
        .enumerate()
        .map(|(i, xi)| {
            xs.iter()
                .enumerate()
                .filter(|(j, _)| *j != i)
                .try_fold(BjjScalar::one(), |acc, (_, xj)| {
                    let num = xj.neg();
                    let den = (*xi - xj).inverse().ok_or_else(|| {
                        "lagrange xs contains duplicate field elements".to_string()
                    })?;
                    Ok::<_, String>(acc * num * den)
                })
        })
        .collect()
}

pub(crate) fn encrypt_vote(
    votes: &[bool],
    tally_public_key: BjjPublicKey,
) -> Result<(Vec<ElGamalCiphertext>, Vec<Fr>), String> {
    if votes.iter().filter(|&&v| v).count() != VOTES_PER_VOTER {
        return Err(format!(
            "ballot must have exactly VOTES_PER_VOTER=={VOTES_PER_VOTER} true entries"
        ));
    }
    let generator = BjjPoint::generator();
    let tally_point = tally_public_key.to_point();
    let mut cts = Vec::with_capacity(votes.len());
    let mut rands = Vec::with_capacity(votes.len());
    for &vote in votes {
        let r = Fr::rand(&mut OsRng);
        let r_point = generator.multiply_by(r);
        let encrypted_mask = tally_point.multiply_by(r);
        let c = if vote {
            encrypted_mask.add(generator)
        } else {
            encrypted_mask
        };
        cts.push(ElGamalCiphertext { r: r_point, c });
        rands.push(r);
    }
    Ok((cts, rands))
}

/// Homomorphically sums ciphertext vectors (same index across voters).
///
/// # Errors
///
/// Returns an error when voters do not provide ciphertext vectors of equal length.
pub fn sum_ciphertexts(all: &[Vec<ElGamalCiphertext>]) -> Result<Vec<(Fr, Fr, Fr, Fr)>, String> {
    if all.is_empty() {
        return Ok(vec![]);
    }
    let k = all[0].len();
    if !all.iter().all(|voter_cts| voter_cts.len() == k) {
        return Err("all ciphertext vectors must have the same candidate count".into());
    }
    Ok((0..k)
        .map(|j| {
            let mut accumulated = ElGamalCiphertext::identity();
            for voter_cts in all {
                accumulated = accumulated.add(&voter_cts[j]);
            }
            let accumulated_r = accumulated.randomization_point();
            let accumulated_c = accumulated.masked_point();
            (
                accumulated_r.0,
                accumulated_r.1,
                accumulated_c.0,
                accumulated_c.1,
            )
        })
        .collect())
}

/// Decrypts the tally given the accumulated (ΣR, ΣC) per candidate and `sk_tally`.
///
/// Returns vote counts per candidate (solved by baby-step giant-step DLOG).
/// Pass `MAX_VOTERS` (or the actual registered voter count) as `max_voters`.
///
/// # Errors
///
/// Returns an error when any accumulated point is invalid or the discrete log
/// search does not find a tally in `[0, max_voters]`.
pub fn decrypt_tally(
    sums: &[(Fr, Fr, Fr, Fr)],
    sk_tally: Fr,
    max_voters: usize,
) -> Result<Vec<u64>, String> {
    try_decrypt_tally(sums, sk_tally, max_voters)
}

/// Fallible tally decryption for callers that want to handle validation
/// failures explicitly.
///
/// # Errors
///
/// Returns an error when any accumulated point is invalid or the discrete log
/// search does not find a tally in `[0, max_voters]`.
pub fn try_decrypt_tally(
    sums: &[(Fr, Fr, Fr, Fr)],
    sk_tally: Fr,
    max_voters: usize,
) -> Result<Vec<u64>, String> {
    // The caller controls all inputs, so we validate every point before using it.
    let generator = BjjPoint::generator();
    sums.iter()
        .enumerate()
        .map(|(idx, &(rx, ry, cx, cy))| {
            let sum_r = BjjPoint::from_tuple((rx, ry));
            let sum_c = BjjPoint::from_tuple((cx, cy));
            sum_r.validate(&format!("ΣR[{idx}]"))?;
            sum_c.validate(&format!("ΣC[{idx}]"))?;

            let decrypted_mask = sum_r.multiply_by(sk_tally);
            let vote_sum_point = sum_c.subtract(decrypted_mask);
            try_dlog_small(vote_sum_point, generator, max_voters as u64).ok_or_else(|| {
                format!("discrete log not found for candidate {idx} in [0, {max_voters}]")
            })
        })
        .collect()
}

/// Combines `t` partial decryptions per candidate using Lagrange coefficients
/// and recovers the cleartext counts, WITHOUT ever reconstructing `sk_tally`.
///
/// Per SPEC §3.11: "los trustees MUST publicar decrypt-shares del agregado",
/// so this function is the canonical finalisation path — no single party ever
/// holds the combined secret.
///
/// `partials[p][c]` = the `p`-th participating trustee's partial decryption of
/// candidate `c`, i.e. `D_{p,c} = share_p * ΣR[c]`.
///
/// The combined mask is `M_c = Σ_p λ_p · D_{p,c}`, which by Lagrange
/// interpolation equals `sk_tally · ΣR[c]`. We then solve the DLOG of
/// `ΣC[c] − M_c` to recover the vote count for that candidate.
///
/// # Errors
///
/// Returns an error when the input dimensions do not match, when any point is
/// invalid, or when a DLOG cannot be recovered inside `[0, max_voters]`.
pub fn combine_partials_and_decrypt(
    sums: &[(Fr, Fr, Fr, Fr)],
    partials_per_participant: &[Vec<(Fr, Fr)>],
    lagrange_coeffs: &[BjjScalar],
    max_voters: usize,
) -> Result<Vec<u64>, String> {
    if partials_per_participant.len() != lagrange_coeffs.len() {
        return Err(format!(
            "lagrange coefficient count ({}) does not match participant count ({})",
            lagrange_coeffs.len(),
            partials_per_participant.len(),
        ));
    }
    if partials_per_participant.is_empty() {
        return Err("at least one participating trustee is required".into());
    }

    let candidate_count = sums.len();
    for (p, participant_partials) in partials_per_participant.iter().enumerate() {
        if participant_partials.len() != candidate_count {
            return Err(format!(
                "participant {p} provided {} partial decryptions but {candidate_count} are expected",
                participant_partials.len(),
            ));
        }
    }

    let generator = BjjPoint::generator();

    sums.iter()
        .enumerate()
        .map(|(idx, &(rx, ry, cx, cy))| {
            let sum_r = BjjPoint::from_tuple((rx, ry));
            let sum_c = BjjPoint::from_tuple((cx, cy));
            sum_r.validate(&format!("ΣR[{idx}]"))?;
            sum_c.validate(&format!("ΣC[{idx}]"))?;

            let mut combined_mask = BjjPoint::identity();
            for (p, participant_partials) in partials_per_participant.iter().enumerate() {
                let partial = BjjPoint::from_tuple(participant_partials[idx]);
                partial.validate(&format!("partial[{p}][{idx}]"))?;
                combined_mask = combined_mask.add(point_mul(partial, lagrange_coeffs[p]));
            }

            let vote_sum_point = sum_c.subtract(combined_mask);
            try_dlog_small(vote_sum_point, generator, max_voters as u64).ok_or_else(|| {
                format!("discrete log not found for candidate {idx} in [0, {max_voters}]")
            })
        })
        .collect()
}

fn try_dlog_small(target: BjjPoint, generator: BjjPoint, max: u64) -> Option<u64> {
    use std::collections::HashMap;

    let m = (max as f64).sqrt().ceil() as u64 + 1;

    let mut table: HashMap<([u8; 32], [u8; 32]), u64> = HashMap::with_capacity(m as usize + 1);
    let mut baby = BjjPoint::identity();
    for j in 0..=m {
        let coords = baby.to_tuple();
        table.insert((encode_canonical_fr(coords.0), encode_canonical_fr(coords.1)), j);
        baby = baby.add(generator);
    }

    let giant_step = generator.multiply_by(Fr::from(m));
    let neg_giant_step = giant_step.negate();

    let mut giant = target;
    for i in 0..=m {
        let coords = giant.to_tuple();
        let key = (encode_canonical_fr(coords.0), encode_canonical_fr(coords.1));
        if let Some(&j) = table.get(&key) {
            let x = i * m + j;
            if x <= max {
                return Some(x);
            }
        }
        giant = giant.add(neg_giant_step);
    }

    None
}

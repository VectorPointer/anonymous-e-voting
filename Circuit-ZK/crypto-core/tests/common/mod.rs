#![allow(clippy::expect_used, clippy::unwrap_used)]

use ark_bn254::Fr;
use ark_ec::CurveGroup;
use ark_ed_on_bn254::{EdwardsAffine, EdwardsProjective};
use ark_ff::{BigInteger, One, PrimeField, Zero};
use std::str::FromStr;

use crypto_core::{BJJ_PK_BYTES, FR_BYTES, NUM_CANDIDATES, VOTES_PER_VOTER};

pub fn encode_canonical_fr(fr: Fr) -> [u8; FR_BYTES] {
    let raw = fr.into_bigint().to_bytes_le();
    let mut out = [0u8; FR_BYTES];
    out[..raw.len().min(FR_BYTES)].copy_from_slice(&raw[..raw.len().min(FR_BYTES)]);
    out
}

pub const ELGAMAL_CT_BYTES: usize = 4 * FR_BYTES;
pub const PROOF_SCALARS_BYTES: usize = 5 * FR_BYTES;

pub fn fixed_election_id(id: u64) -> [u8; FR_BYTES] {
    encode_canonical_fr(Fr::from(id))
}

pub fn decode_u64_le_vec(bytes: &[u8]) -> Vec<u64> {
    assert_eq!(bytes.len() % std::mem::size_of::<u64>(), 0);
    bytes
        .chunks_exact(std::mem::size_of::<u64>())
        .map(|chunk| u64::from_le_bytes(chunk.try_into().expect("u64 chunk")))
        .collect()
}

pub fn flatten(chunks: &[Vec<u8>]) -> Vec<u8> {
    chunks
        .iter()
        .flat_map(|chunk| chunk.iter().copied())
        .collect()
}

pub fn split_tally_keypair(bytes: &[u8]) -> ([u8; FR_BYTES], Vec<u8>) {
    assert_eq!(bytes.len(), FR_BYTES + BJJ_PK_BYTES);
    let mut secret_key = [0u8; FR_BYTES];
    secret_key.copy_from_slice(&bytes[..FR_BYTES]);
    (secret_key, bytes[FR_BYTES..].to_vec())
}

pub fn ballot_for_voter(voter_index: usize) -> Vec<u8> {
    let mut ballot = vec![0u8; NUM_CANDIDATES];
    for offset in 0..VOTES_PER_VOTER {
        ballot[(voter_index + offset) % NUM_CANDIDATES] = 1;
    }
    ballot
}

pub fn expected_counts(ballots: &[Vec<u8>]) -> Vec<u64> {
    let mut counts = vec![0u64; NUM_CANDIDATES];
    for ballot in ballots {
        assert_eq!(ballot.len(), NUM_CANDIDATES);
        for (candidate, &value) in ballot.iter().enumerate() {
            counts[candidate] += u64::from(value != 0);
        }
    }
    counts
}

pub fn sum_ciphertexts_from_public_inputs(all_public_inputs: &[Vec<u8>]) -> Vec<u8> {
    let mut out = Vec::with_capacity(NUM_CANDIDATES * ELGAMAL_CT_BYTES);
    for candidate in 0..NUM_CANDIDATES {
        let mut sum_r = EdwardsProjective::zero();
        let mut sum_c = EdwardsProjective::zero();

        for public_inputs in all_public_inputs {
            assert_eq!(
                public_inputs.len(),
                PROOF_SCALARS_BYTES + NUM_CANDIDATES * ELGAMAL_CT_BYTES
            );
            let ciphertext_bytes = &public_inputs[PROOF_SCALARS_BYTES..];
            let offset = candidate * ELGAMAL_CT_BYTES;
            let rx = Fr::from_le_bytes_mod_order(&ciphertext_bytes[offset..offset + FR_BYTES]);
            let ry = Fr::from_le_bytes_mod_order(
                &ciphertext_bytes[offset + FR_BYTES..offset + 2 * FR_BYTES],
            );
            let cx = Fr::from_le_bytes_mod_order(
                &ciphertext_bytes[offset + 2 * FR_BYTES..offset + 3 * FR_BYTES],
            );
            let cy = Fr::from_le_bytes_mod_order(
                &ciphertext_bytes[offset + 3 * FR_BYTES..offset + ELGAMAL_CT_BYTES],
            );

            sum_r += EdwardsAffine::new_unchecked(rx, ry);
            sum_c += EdwardsAffine::new_unchecked(cx, cy);
        }

        let sum_r = sum_r.into_affine();
        let sum_c = sum_c.into_affine();
        out.extend_from_slice(&encode_canonical_fr(sum_r.x));
        out.extend_from_slice(&encode_canonical_fr(sum_r.y));
        out.extend_from_slice(&encode_canonical_fr(sum_c.x));
        out.extend_from_slice(&encode_canonical_fr(sum_c.y));
    }
    out
}

#[allow(dead_code)]
pub fn solidity_is_on_curve_coords(x: Fr, y: Fr) -> bool {
    let x2 = x * x;
    let y2 = y * y;
    let lhs = x2 + y2;
    let rhs = Fr::one()
        + Fr::from_str(
            "9706598848417545097372247223557719406784115219466060233080913168975159366771",
        )
        .expect("curve d")
            * x2
            * y2;
    lhs == rhs
}

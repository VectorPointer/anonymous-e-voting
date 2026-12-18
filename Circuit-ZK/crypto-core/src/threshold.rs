use ark_ff::{PrimeField, UniformRand};
use rand::rngs::OsRng;

use crate::dkg::{bjj_scalar_to_le_bytes, parse_bjj_scalar, point_mul, BjjScalar};
use crate::primitives::BjjPoint;
use crate::BJJ_PK_BYTES;

const SCALAR_BYTES: usize = 32;

pub struct ShareCorrectnessProof {
    pub commitment: [u8; BJJ_PK_BYTES],
    pub challenge: [u8; SCALAR_BYTES],
    pub response: [u8; SCALAR_BYTES],
}

impl ShareCorrectnessProof {
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(BJJ_PK_BYTES + 2 * SCALAR_BYTES);
        out.extend_from_slice(&self.commitment);
        out.extend_from_slice(&self.challenge);
        out.extend_from_slice(&self.response);
        out
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() != BJJ_PK_BYTES + 2 * SCALAR_BYTES {
            return Err(format!(
                "share correctness proof must be {} bytes, got {}",
                BJJ_PK_BYTES + 2 * SCALAR_BYTES,
                bytes.len()
            ));
        }
        let commitment: [u8; BJJ_PK_BYTES] = bytes[..BJJ_PK_BYTES].try_into().unwrap();
        let challenge: [u8; SCALAR_BYTES] = bytes[BJJ_PK_BYTES..BJJ_PK_BYTES + SCALAR_BYTES]
            .try_into()
            .unwrap();
        let response: [u8; SCALAR_BYTES] = bytes[BJJ_PK_BYTES + SCALAR_BYTES..].try_into().unwrap();
        Ok(Self {
            commitment,
            challenge,
            response,
        })
    }
}

// Schnorr-style proof of knowledge of `s` such that `partial = s · R`.
// Scalar arithmetic must be done modulo the Baby JubJub subgroup order
// (BjjScalar). Mixing in BN254 Fr (~2²⁵⁴) here would silently break the
// equation `R · response = commitment + partial · challenge` as soon as
// `r + e·s` wrapped past 2²⁵⁴ but stayed below 2 × subgroup_order.
pub(crate) fn generate_share_correctness_proof(
    secret_share: BjjScalar,
    partial_decryption: BjjPoint,
    aggregated_r: BjjPoint,
    election_id: &[u8],
    trustee_id: &str,
) -> ShareCorrectnessProof {
    let r_scalar = BjjScalar::rand(&mut OsRng);
    let commitment_point = point_mul(aggregated_r, r_scalar);

    let mut hash_input = Vec::new();
    hash_input.extend_from_slice(&commitment_point.to_bytes());
    hash_input.extend_from_slice(&partial_decryption.to_bytes());
    hash_input.extend_from_slice(&aggregated_r.to_bytes());
    hash_input.extend_from_slice(election_id);
    hash_input.extend_from_slice(trustee_id.as_bytes());

    let challenge_fr = BjjScalar::from_le_bytes_mod_order(&hash_input);

    let response_scalar = r_scalar + challenge_fr * secret_share;

    ShareCorrectnessProof {
        commitment: commitment_point.to_bytes().try_into().unwrap(),
        challenge: bjj_scalar_to_le_bytes(challenge_fr),
        response: bjj_scalar_to_le_bytes(response_scalar),
    }
}

pub(crate) fn verify_share_correctness_proof(
    proof: &ShareCorrectnessProof,
    partial_decryption: BjjPoint,
    aggregated_r: BjjPoint,
    election_id: &[u8],
    trustee_id: &str,
) -> Result<bool, String> {
    let commitment_point = BjjPoint::parse_bytes(&proof.commitment, "proof_commitment")?;
    let challenge_fr = parse_bjj_scalar(&proof.challenge, "proof_challenge")?;
    let response_fr = parse_bjj_scalar(&proof.response, "proof_response")?;

    let lhs = point_mul(aggregated_r, response_fr);
    let rhs = commitment_point.add(point_mul(partial_decryption, challenge_fr));

    let mut hash_input = Vec::new();
    hash_input.extend_from_slice(&proof.commitment);
    hash_input.extend_from_slice(&partial_decryption.to_bytes());
    hash_input.extend_from_slice(&aggregated_r.to_bytes());
    hash_input.extend_from_slice(election_id);
    hash_input.extend_from_slice(trustee_id.as_bytes());

    let expected_challenge = BjjScalar::from_le_bytes_mod_order(&hash_input);

    if challenge_fr != expected_challenge {
        return Ok(false);
    }

    Ok(lhs == rhs)
}

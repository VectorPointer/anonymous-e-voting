use wasm_bindgen::prelude::*;

use crate::dkg::parse_bjj_scalar;
use crate::threshold::{
    generate_share_correctness_proof, verify_share_correctness_proof, ShareCorrectnessProof,
};
use crate::primitives::BjjPoint;

use super::js_error;

#[wasm_bindgen]
pub struct ThresholdOps;

#[wasm_bindgen]
impl ThresholdOps {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        ThresholdOps
    }

    #[wasm_bindgen(js_name = generateShareCorrectnessProof)]
    pub fn generate_share_correctness_proof(
        &self,
        sk_share_bytes: &[u8],
        partial_decryption_bytes: &[u8],
        aggregated_r_bytes: &[u8],
        election_id: &[u8],
        trustee_id: &str,
    ) -> Result<Vec<u8>, JsValue> {
        let sk = parse_bjj_scalar(sk_share_bytes, "sk_share").map_err(js_error)?;
        let partial_decryption =
            BjjPoint::parse_bytes(partial_decryption_bytes, "partial_decryption")
                .map_err(js_error)?;
        let aggregated_r = BjjPoint::parse_bytes(aggregated_r_bytes, "aggregated_R")
                .map_err(js_error)?;

        let proof = generate_share_correctness_proof(
            sk,
            partial_decryption,
            aggregated_r,
            election_id,
            trustee_id,
        );

        Ok(proof.to_bytes())
    }

    #[wasm_bindgen(js_name = verifyShareCorrectnessProof)]
    pub fn verify_share_correctness_proof(
        &self,
        proof_bytes: &[u8],
        partial_decryption_bytes: &[u8],
        aggregated_r_bytes: &[u8],
        election_id: &[u8],
        trustee_id: &str,
    ) -> Result<bool, JsValue> {
        let proof = ShareCorrectnessProof::from_bytes(proof_bytes).map_err(js_error)?;
        let partial_decryption =
            BjjPoint::parse_bytes(partial_decryption_bytes, "partial_decryption")
                .map_err(js_error)?;
        let aggregated_r = BjjPoint::parse_bytes(aggregated_r_bytes, "aggregated_R")
                .map_err(js_error)?;

        verify_share_correctness_proof(
            &proof,
            partial_decryption,
            aggregated_r,
            election_id,
            trustee_id,
        )
        .map_err(js_error)
    }
}

use wasm_bindgen::prelude::*;

use crate::dkg::{
    CommitmentSet, EncryptedShare, JointPublicKey, OperationalKeypair, PolynomialBundle,
    SecretPolynomial, Share, ShareSet,
};
use crate::primitives::{parse_canonical_fr, BjjPoint};

use super::js_error;

#[wasm_bindgen]
pub struct DkgCeremony;

#[wasm_bindgen]
impl DkgCeremony {
    #[wasm_bindgen(constructor)]
    pub fn new() -> DkgCeremony {
        DkgCeremony
    }

    /// Generates an operational keypair for the DKG ceremony.
    /// Returns `sk(32) ‖ pk.x(32) ‖ pk.y(32)` = 96 bytes.
    #[wasm_bindgen(js_name = generateKeypair)]
    pub fn generate_keypair(&self) -> Vec<u8> {
        OperationalKeypair::generate().to_bytes()
    }

    /// Generates a random polynomial of degree `threshold - 1`.
    ///
    /// Returns `coefficients(t * 32) ‖ commitments(t * 64)` bytes.
    /// The caller MUST keep coefficients secret and broadcast commitments.
    #[wasm_bindgen(js_name = generatePolynomial)]
    pub fn generate_polynomial(&self, threshold: u32) -> Result<Vec<u8>, JsValue> {
        PolynomialBundle::generate(threshold as usize)
            .map(|bundle| bundle.to_bytes())
            .map_err(js_error)
    }

    /// Evaluates the polynomial at `trustee_index` (1-indexed) to produce a share.
    ///
    /// `coeffs_bytes`: secret coefficients from `generatePolynomial` (t × 32 bytes).
    /// Returns a 32-byte BjjScalar share.
    #[wasm_bindgen(js_name = evaluateShare)]
    pub fn evaluate_share(
        &self,
        coeffs_bytes: &[u8],
        threshold: u32,
        trustee_index: u32,
    ) -> Result<Vec<u8>, JsValue> {
        let polynomial = SecretPolynomial::parse(coeffs_bytes, threshold as usize, "coeffs")
            .map_err(js_error)?;
        polynomial
            .evaluate_share(trustee_index)
            .map(|share| share.to_vec())
            .map_err(js_error)
    }

    /// Encrypts a share for sending via the relay.
    ///
    /// `share_bytes`: 32-byte BjjScalar from evaluateShare.
    /// Returns 80 bytes: `nonce(16) ‖ ciphertext(32) ‖ mac(32)`.
    #[wasm_bindgen(js_name = encryptShare)]
    pub fn encrypt_share(
        &self,
        share_bytes: &[u8],
        sender_sk_bytes: &[u8],
        recipient_pk_bytes: &[u8],
        context: &[u8],
    ) -> Result<Vec<u8>, JsValue> {
        let share = Share::parse(share_bytes, "share").map_err(js_error)?;
        let sender_keypair = OperationalKeypair::from_secret_key_bytes(sender_sk_bytes, "sender_sk")
            .map_err(js_error)?;
        let recipient_pk =
            BjjPoint::parse_bytes(recipient_pk_bytes, "recipient_pk").map_err(js_error)?;
        EncryptedShare::encrypt(
            share,
            sender_keypair.secret_key_scalar(),
            recipient_pk,
            context,
        )
        .map(|encrypted| encrypted.to_vec())
            .map_err(js_error)
    }

    /// Decrypts a received share.
    ///
    /// Returns 32-byte BjjScalar share.
    #[wasm_bindgen(js_name = decryptShare)]
    pub fn decrypt_share(
        &self,
        encrypted: &[u8],
        recipient_sk_bytes: &[u8],
        sender_pk_bytes: &[u8],
        context: &[u8],
    ) -> Result<Vec<u8>, JsValue> {
        let recipient_keypair =
            OperationalKeypair::from_secret_key_bytes(recipient_sk_bytes, "recipient_sk")
            .map_err(js_error)?;
        let sender_pk = BjjPoint::parse_bytes(sender_pk_bytes, "sender_pk").map_err(js_error)?;
        let encrypted = EncryptedShare::parse(encrypted, "encrypted").map_err(js_error)?;
        encrypted
            .decrypt(recipient_keypair.secret_key_scalar(), sender_pk, context)
            .map(|share| share.to_vec())
            .map_err(js_error)
    }

    /// Verifies a share against the sender's public commitments.
    ///
    /// Returns `true` if `share · G == Σ_k C_k · index^k` in the BJJ scalar field.
    #[wasm_bindgen(js_name = verifyShare)]
    pub fn verify_share(
        &self,
        share_bytes: &[u8],
        recipient_index: u32,
        commitments_bytes: &[u8],
        threshold: u32,
    ) -> Result<bool, JsValue> {
        let share = Share::parse(share_bytes, "share").map_err(js_error)?;
        let commitments = CommitmentSet::parse(commitments_bytes, threshold as usize, "commitments")
            .map_err(js_error)?;
        commitments
            .verify_share(share, recipient_index)
            .map_err(js_error)
    }

    /// Sums verified shares to produce the local secret share.
    ///
    /// Input: concatenated 32-byte BjjScalar shares. Output: 32-byte sum.
    #[wasm_bindgen(js_name = accumulateShares)]
    pub fn accumulate_shares(&self, shares_flat: &[u8]) -> Result<Vec<u8>, JsValue> {
        ShareSet::parse_flat(shares_flat, "shares")
            .map(|shares| shares.accumulate().to_vec())
            .map_err(js_error)
    }

    /// Converts a BjjScalar local secret share to BN254 Fr (for tally compatibility).
    ///
    /// Input: 32-byte BjjScalar. Output: 32-byte BN254 Fr (same integer value).
    #[wasm_bindgen(js_name = shareToTallyKey)]
    pub fn share_to_tally_key(&self, share_bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
        Share::parse(share_bytes, "share")
            .map(|share| share.to_tally_key_bytes().to_vec())
            .map_err(js_error)
    }

    /// Computes the joint public key from all trustees' constant-term commitments.
    ///
    /// Input: concatenated `C_{i,0}` points (each 64 bytes).
    /// Output: 64-byte joint public key.
    #[wasm_bindgen(js_name = computeJointPublicKey)]
    pub fn compute_joint_public_key(
        &self,
        constant_commitments_flat: &[u8],
    ) -> Result<Vec<u8>, JsValue> {
        let commitments =
            CommitmentSet::parse_flat(constant_commitments_flat, "constant_commitments")
                .map_err(js_error)?;
        Ok(JointPublicKey::from_constant_commitments(commitments.as_points())
            .to_bytes()
            .to_vec())
    }

    /// Computes a partial decryption: `D = sk_share * R` for tally.
    ///
    /// `aggregated_r_bytes`: 64 bytes (x ‖ y of the aggregated R point).
    /// Returns 64 bytes (x ‖ y of the partial decryption point D).
    #[wasm_bindgen(js_name = computePartialDecryption)]
    pub fn compute_partial_decryption(
        &self,
        sk_share_bytes: &[u8],
        aggregated_r_bytes: &[u8],
    ) -> Result<Vec<u8>, JsValue> {
        let sk = parse_canonical_fr(sk_share_bytes, "sk_share").map_err(js_error)?;
        let aggregated_r =
            BjjPoint::parse_bytes(aggregated_r_bytes, "aggregated_R").map_err(js_error)?;
        Ok(aggregated_r.multiply_by(sk).to_bytes())
    }
}

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    XChaCha20Poly1305,
};
use rand::{rngs::OsRng, RngCore};
use wasm_bindgen::prelude::*;
use zeroize::Zeroizing;

use crate::primitives::{encode_canonical_fr, BjjSecretKey};
use crate::FR_BYTES;

use super::{js_error, parse_canonical_fr_js, Commitment, IdentitySecret, VoteId};

const IDENTITY_BLOB_VERSION: u8 = 1;
const IDENTITY_SALT_LEN: usize = 16;
const IDENTITY_NONCE_LEN: usize = 24;
const IDENTITY_AEAD_KEY_LEN: usize = 32;
const IDENTITY_AEAD_TAG_LEN: usize = 16;
const IDENTITY_ARGON2_MEMORY_KIB: u32 = 64 * 1024;
const IDENTITY_ARGON2_ITERATIONS: u32 = 3;
const IDENTITY_ARGON2_LANES: u32 = 1;
const IDENTITY_ASSOCIATED_DATA: &[u8] = b"pti.identity.sealed.v1";

fn identity_kdf() -> Result<Argon2<'static>, String> {
    let params = Params::new(
        IDENTITY_ARGON2_MEMORY_KIB,
        IDENTITY_ARGON2_ITERATIONS,
        IDENTITY_ARGON2_LANES,
        Some(IDENTITY_AEAD_KEY_LEN),
    )
    .map_err(|e| format!("invalid identity KDF parameters: {e}"))?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

fn derive_identity_key(
    passphrase: &str,
    salt: &[u8; IDENTITY_SALT_LEN],
) -> Result<Zeroizing<[u8; IDENTITY_AEAD_KEY_LEN]>, String> {
    if passphrase.is_empty() {
        return Err("identity passphrase cannot be empty".into());
    }

    let mut key = Zeroizing::new([0u8; IDENTITY_AEAD_KEY_LEN]);
    identity_kdf()?
        .hash_password_into(passphrase.as_bytes(), salt, key.as_mut())
        .map_err(|e| format!("identity key derivation failed: {e}"))?;
    Ok(key)
}

fn seal_secret_key(secret_key_bytes: &[u8], passphrase: &str) -> Result<Vec<u8>, String> {
    if secret_key_bytes.len() != FR_BYTES {
        return Err(format!(
            "identity secret key must be {FR_BYTES} bytes before sealing"
        ));
    }

    let mut salt = [0u8; IDENTITY_SALT_LEN];
    let mut nonce = [0u8; IDENTITY_NONCE_LEN];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);

    let key = derive_identity_key(passphrase, &salt)?;
    let cipher = XChaCha20Poly1305::new_from_slice(key.as_ref())
        .map_err(|_| "invalid identity encryption key length".to_string())?;
    let ciphertext = cipher
        .encrypt(
            (&nonce).into(),
            Payload {
                msg: secret_key_bytes,
                aad: IDENTITY_ASSOCIATED_DATA,
            },
        )
        .map_err(|_| "failed to encrypt identity".to_string())?;

    let mut out = Vec::with_capacity(1 + IDENTITY_SALT_LEN + IDENTITY_NONCE_LEN + ciphertext.len());
    out.push(IDENTITY_BLOB_VERSION);
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

fn unseal_secret_key(
    sealed_identity: &[u8],
    passphrase: &str,
) -> Result<Zeroizing<Vec<u8>>, String> {
    let min_len = 1 + IDENTITY_SALT_LEN + IDENTITY_NONCE_LEN + FR_BYTES + IDENTITY_AEAD_TAG_LEN;
    if sealed_identity.len() < min_len {
        return Err("sealed identity blob is too short".into());
    }
    if sealed_identity[0] != IDENTITY_BLOB_VERSION {
        return Err(format!(
            "unsupported sealed identity version: {}",
            sealed_identity[0]
        ));
    }

    let salt_start = 1;
    let nonce_start = salt_start + IDENTITY_SALT_LEN;
    let ciphertext_start = nonce_start + IDENTITY_NONCE_LEN;
    let salt: [u8; IDENTITY_SALT_LEN] = sealed_identity[salt_start..nonce_start]
        .try_into()
        .map_err(|_| "sealed identity salt is truncated".to_string())?;
    let nonce: [u8; IDENTITY_NONCE_LEN] = sealed_identity[nonce_start..ciphertext_start]
        .try_into()
        .map_err(|_| "sealed identity nonce is truncated".to_string())?;

    let key = derive_identity_key(passphrase, &salt)?;
    let cipher = XChaCha20Poly1305::new_from_slice(key.as_ref())
        .map_err(|_| "invalid identity decryption key length".to_string())?;
    let plaintext = cipher
        .decrypt(
            (&nonce).into(),
            Payload {
                msg: &sealed_identity[ciphertext_start..],
                aad: IDENTITY_ASSOCIATED_DATA,
            },
        )
        .map_err(|_| "invalid passphrase or corrupted sealed identity".to_string())?;

    if plaintext.len() != FR_BYTES {
        return Err(format!(
            "sealed identity decrypted to {} bytes, expected {FR_BYTES}",
            plaintext.len()
        ));
    }
    BjjSecretKey::try_from_le_bytes(&plaintext, "sealed_identity.secret_key")?;
    Ok(Zeroizing::new(plaintext))
}

#[wasm_bindgen]
pub struct Identity {
    sk: Zeroizing<Vec<u8>>,
    pk: Vec<u8>,
}

impl Default for Identity {
    fn default() -> Self {
        Self::new()
    }
}

impl Identity {
    fn from_secret(secret_key: BjjSecretKey) -> Self {
        Self {
            sk: Zeroizing::new(secret_key.to_le_bytes().to_vec()),
            pk: secret_key.public_key().to_bytes(),
        }
    }

    fn secret_key(&self) -> Result<BjjSecretKey, String> {
        BjjSecretKey::try_from_le_bytes(self.sk.as_ref(), "sk")
    }

    pub fn from_secret_key(secret_key_bytes: &[u8]) -> Result<Self, String> {
        let secret_key = BjjSecretKey::try_from_le_bytes(secret_key_bytes, "secret_key_bytes")?;
        Ok(Self::from_secret(secret_key))
    }

    fn from_encrypted_blob(sealed_identity: &[u8], passphrase: &str) -> Result<Self, String> {
        let secret_key_bytes = unseal_secret_key(sealed_identity, passphrase)?;
        let secret_key =
            BjjSecretKey::try_from_le_bytes(secret_key_bytes.as_ref(), "sealed_identity.sk")?;
        Ok(Self::from_secret(secret_key))
    }

    pub(super) fn secret_key_bytes(&self) -> &[u8] {
        self.sk.as_ref()
    }
}

#[wasm_bindgen]
impl Identity {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::from_secret(BjjSecretKey::random())
    }

    #[wasm_bindgen(js_name = create)]
    pub fn create() -> Self {
        Self::new()
    }

    #[wasm_bindgen(js_name = fromEncrypted)]
    pub fn from_encrypted(sealed_identity: &[u8], passphrase: &str) -> Result<Self, JsValue> {
        Self::from_encrypted_blob(sealed_identity, passphrase).map_err(js_error)
    }

    #[wasm_bindgen(js_name = sealSecretKey)]
    pub fn seal_secret_key_bytes(
        secret_key_bytes: &[u8],
        passphrase: &str,
    ) -> Result<Vec<u8>, JsValue> {
        BjjSecretKey::try_from_le_bytes(secret_key_bytes, "secret_key_bytes").map_err(js_error)?;
        seal_secret_key(secret_key_bytes, passphrase).map_err(js_error)
    }

    #[wasm_bindgen(js_name = sealIdentitySecret)]
    pub fn seal_identity_secret(
        secret_key: &IdentitySecret,
        passphrase: &str,
    ) -> Result<Vec<u8>, JsValue> {
        BjjSecretKey::try_from_le_bytes(secret_key.as_bytes(), "secret_key").map_err(js_error)?;
        seal_secret_key(secret_key.as_bytes(), passphrase).map_err(js_error)
    }

    pub fn seal(&self, passphrase: &str) -> Result<Vec<u8>, JsValue> {
        seal_secret_key(self.sk.as_ref(), passphrase).map_err(js_error)
    }

    #[wasm_bindgen(js_name = publicKey)]
    pub fn public_key(&self) -> Vec<u8> {
        self.pk.clone()
    }

    #[wasm_bindgen(js_name = commitmentForElection)]
    pub fn commitment_for_election(&self, election_id_bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
        let election_id = parse_canonical_fr_js(election_id_bytes, "election_id")?;
        let secret_key = self.secret_key().map_err(js_error)?;
        Ok(encode_canonical_fr(secret_key.election_commitment(election_id)).to_vec())
    }

    #[wasm_bindgen(js_name = commitmentForVoteId)]
    pub fn commitment_for_election_id(&self, election_id: &VoteId) -> Result<Commitment, JsValue> {
        let election_id = parse_canonical_fr_js(election_id.as_bytes(), "election_id")?;
        let secret_key = self.secret_key().map_err(js_error)?;
        Ok(Commitment::from_bytes(encode_canonical_fr(
            secret_key.election_commitment(election_id),
        )))
    }
}

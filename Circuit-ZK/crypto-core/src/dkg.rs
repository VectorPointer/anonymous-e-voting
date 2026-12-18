//! Distributed Key Generation (DKG) using Feldman VSS over Baby JubJub.
//!
//! Each trustee generates a random polynomial, publishes commitments (points on
//! the curve), and sends encrypted shares to every other trustee.  Shares are
//! verifiable against the commitments.  The joint public key is the sum of all
//! constant-term commitments and corresponds to a "virtual" secret key that is
//! never reconstructed.
//!
//! ## Important: scalar field choice
//!
//! Feldman VSS requires that the polynomial arithmetic is done in the **group
//! scalar field** (the order of the prime-order subgroup of Baby JubJub), NOT
//! in the BN254 scalar field.  These are different primes:
//!
//! - BN254 Fr ≈ 2^254  (used for circuit arithmetic, coordinates, etc.)
//! - BJJ scalar field ≈ 2^253  (the actual group order of Baby JubJub)
//!
//! Using BN254 Fr for polynomial arithmetic would break the homomorphism
//! `f(x)·G = Σ C_k·x^k` because the modular reduction would differ.
//!
//! The DKG coefficients and shares are therefore `BjjScalar` elements.  The
//! final local secret share can be converted to BN254 Fr for compatibility
//! with the existing tally decryption infrastructure (the integer value fits
//! because BJJ order < BN254 order).
//!
//! ## Share encryption
//!
//! Shares are encrypted using static-static ECDH on Baby JubJub followed by
//! SHA-256-based key derivation and XOR stream cipher + HMAC-SHA256 MAC.

use ark_bn254::Fr;
use ark_ec::{CurveGroup, PrimeGroup};
use ark_ed_on_bn254::{EdwardsAffine, EdwardsProjective};
use ark_ff::{BigInteger, PrimeField, UniformRand, Zero};
use rand::rngs::OsRng;
use sha2::{Digest, Sha256};

use crate::primitives::{encode_canonical_fr, BjjPoint, BjjPublicKey, BjjSecretKey};
use crate::{BJJ_PK_BYTES, FR_BYTES};

// ── Scalar field type ────────────────────────────────────────────────────────

/// The scalar field of Baby JubJub (the group order), distinct from BN254 Fr.
pub type BjjScalar = <EdwardsProjective as PrimeGroup>::ScalarField;

/// Byte length of a serialised BjjScalar (little-endian).
const BJJ_SCALAR_BYTES: usize = 32;

// ── Constants ────────────────────────────────────────────────────────────────

/// Byte length of the encryption nonce.
const NONCE_BYTES: usize = 16;
/// Byte length of the HMAC tag.
const MAC_BYTES: usize = 32;
/// Total byte length of an encrypted share: nonce ‖ ciphertext ‖ mac.
pub const ENCRYPTED_SHARE_BYTES: usize = NONCE_BYTES + BJJ_SCALAR_BYTES + MAC_BYTES;
pub const OPERATIONAL_KEYPAIR_BYTES: usize = FR_BYTES + BJJ_PK_BYTES;

// ── Domain types ─────────────────────────────────────────────────────────────

pub(crate) struct OperationalKeypair {
    secret_key: BjjSecretKey,
    public_key: BjjPublicKey,
}

impl OperationalKeypair {
    pub(crate) fn generate() -> Self {
        let secret_key = BjjSecretKey::random();
        Self {
            secret_key,
            public_key: secret_key.public_key(),
        }
    }

    pub(crate) fn from_secret_key_bytes(
        secret_key_bytes: &[u8],
        label: &str,
    ) -> Result<Self, String> {
        let secret_key = BjjSecretKey::try_from_le_bytes(secret_key_bytes, label)?;
        Ok(Self {
            secret_key,
            public_key: secret_key.public_key(),
        })
    }

    pub(crate) fn secret_key_scalar(&self) -> Fr {
        self.secret_key.scalar()
    }

    pub(crate) fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(OPERATIONAL_KEYPAIR_BYTES);
        out.extend_from_slice(&self.secret_key.to_le_bytes());
        out.extend_from_slice(&self.public_key.to_bytes());
        out
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Share {
    value: BjjScalar,
}

impl Share {
    pub(crate) fn from_scalar(value: BjjScalar) -> Self {
        Self { value }
    }

    pub(crate) fn parse(bytes: &[u8], label: &str) -> Result<Self, String> {
        Ok(Self::from_scalar(parse_bjj_scalar(bytes, label)?))
    }

    pub(crate) fn scalar(self) -> BjjScalar {
        self.value
    }

    pub(crate) fn to_bytes(self) -> [u8; BJJ_SCALAR_BYTES] {
        bjj_scalar_to_le_bytes(self.value)
    }

    pub(crate) fn to_vec(self) -> Vec<u8> {
        self.to_bytes().to_vec()
    }

    pub(crate) fn to_tally_key_bytes(self) -> [u8; FR_BYTES] {
        encode_canonical_fr(bjj_scalar_to_fr(self.value))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ShareSet {
    shares: Vec<Share>,
}

impl ShareSet {
    pub(crate) fn parse_flat(bytes: &[u8], label: &str) -> Result<Self, String> {
        if !bytes.len().is_multiple_of(BJJ_SCALAR_BYTES) {
            return Err(format!(
                "{label} length must be a multiple of {BJJ_SCALAR_BYTES}"
            ));
        }

        let shares = (0..bytes.len() / BJJ_SCALAR_BYTES)
            .map(|index| {
                let start = index * BJJ_SCALAR_BYTES;
                Share::parse(
                    &bytes[start..start + BJJ_SCALAR_BYTES],
                    &format!("{label}[{index}]"),
                )
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self { shares })
    }

    pub(crate) fn accumulate(&self) -> Share {
        Share::from_scalar(
            self.shares
                .iter()
                .fold(BjjScalar::zero(), |acc, share| acc + share.value),
        )
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CommitmentSet {
    commitments: Vec<BjjPoint>,
}

impl CommitmentSet {
    pub(crate) fn from_points(commitments: Vec<BjjPoint>) -> Self {
        Self { commitments }
    }

    pub(crate) fn parse_flat(bytes: &[u8], label: &str) -> Result<Self, String> {
        let point_bytes = BJJ_PK_BYTES;
        if !bytes.len().is_multiple_of(point_bytes) {
            return Err(format!(
                "{label} length must be a multiple of {point_bytes}"
            ));
        }

        let commitments = (0..bytes.len() / point_bytes)
            .map(|index| {
                let start = index * point_bytes;
                BjjPoint::parse_bytes(
                    &bytes[start..start + point_bytes],
                    &format!("{label}[{index}]"),
                )
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self { commitments })
    }

    pub(crate) fn parse(
        bytes: &[u8],
        expected_count: usize,
        label: &str,
    ) -> Result<Self, String> {
        let point_bytes = 2 * FR_BYTES;
        if bytes.len() != expected_count * point_bytes {
            return Err(format!(
                "{label} must contain exactly {} bytes for {expected_count} commitments, got {}",
                expected_count * point_bytes,
                bytes.len()
            ));
        }

        let commitments = (0..expected_count)
            .map(|index| {
                let start = index * point_bytes;
                BjjPoint::parse_bytes(
                    &bytes[start..start + point_bytes],
                    &format!("{label}[{index}]"),
                )
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self { commitments })
    }

    pub(crate) fn as_points(&self) -> &[BjjPoint] {
        &self.commitments
    }

    pub(crate) fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.commitments.len() * BJJ_PK_BYTES);
        for commitment in &self.commitments {
            out.extend_from_slice(&commitment.to_bytes());
        }
        out
    }

    pub(crate) fn verify_share(&self, share: Share, recipient_index: u32) -> Result<bool, String> {
        verify_share(share.scalar(), recipient_index, &self.commitments)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SecretPolynomial {
    coefficients: Vec<BjjScalar>,
}

impl SecretPolynomial {
    pub(crate) fn generate_with_commitments(
        threshold: usize,
    ) -> Result<(Self, CommitmentSet), String> {
        if threshold == 0 {
            return Err("threshold must be >= 1".into());
        }
        let generator = BjjPoint::generator();
        let mut coeffs = Vec::with_capacity(threshold);
        let mut commitments = Vec::with_capacity(threshold);
        for _ in 0..threshold {
            let coefficient = loop {
                let candidate = BjjScalar::rand(&mut OsRng);
                if !candidate.is_zero() {
                    break candidate;
                }
            };
            commitments.push(point_mul(generator, coefficient));
            coeffs.push(coefficient);
        }

        Ok((
            Self {
                coefficients: coeffs,
            },
            CommitmentSet::from_points(commitments),
        ))
    }

    pub(crate) fn parse(bytes: &[u8], expected_count: usize, label: &str) -> Result<Self, String> {
        if bytes.len() != expected_count * BJJ_SCALAR_BYTES {
            return Err(format!(
                "{label} must contain exactly {} bytes for {expected_count} coefficients, got {}",
                expected_count * BJJ_SCALAR_BYTES,
                bytes.len()
            ));
        }

        let coefficients = (0..expected_count)
            .map(|index| {
                let start = index * BJJ_SCALAR_BYTES;
                parse_bjj_scalar(
                    &bytes[start..start + BJJ_SCALAR_BYTES],
                    &format!("{label}[{index}]"),
                )
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self { coefficients })
    }

    pub(crate) fn evaluate_share(&self, trustee_index: u32) -> Result<Share, String> {
        Ok(Share::from_scalar(evaluate_share(
            &self.coefficients,
            trustee_index,
        )?))
    }

    pub(crate) fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.coefficients.len() * BJJ_SCALAR_BYTES);
        for coefficient in &self.coefficients {
            out.extend_from_slice(&bjj_scalar_to_le_bytes(*coefficient));
        }
        out
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PolynomialBundle {
    polynomial: SecretPolynomial,
    commitments: CommitmentSet,
}

impl PolynomialBundle {
    pub(crate) fn generate(threshold: usize) -> Result<Self, String> {
        let (polynomial, commitments) = SecretPolynomial::generate_with_commitments(threshold)?;
        Ok(Self {
            polynomial,
            commitments,
        })
    }

    pub(crate) fn to_bytes(&self) -> Vec<u8> {
        let mut out = self.polynomial.to_bytes();
        out.extend_from_slice(&self.commitments.to_bytes());
        out
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct EncryptedShare {
    bytes: [u8; ENCRYPTED_SHARE_BYTES],
}

impl EncryptedShare {
    pub(crate) fn encrypt(
        share: Share,
        sender_sk: Fr,
        recipient_pk: BjjPoint,
        context: &[u8],
    ) -> Result<Self, String> {
        let bytes = encrypt_share(share.scalar(), sender_sk, recipient_pk, context)?;
        Self::parse(&bytes, "encrypted_share")
    }

    pub(crate) fn parse(bytes: &[u8], label: &str) -> Result<Self, String> {
        let bytes: [u8; ENCRYPTED_SHARE_BYTES] = bytes
            .try_into()
            .map_err(|_| format!("{label} must be {ENCRYPTED_SHARE_BYTES} bytes"))?;
        Ok(Self { bytes })
    }

    pub(crate) fn decrypt(
        &self,
        recipient_sk: Fr,
        sender_pk: BjjPoint,
        context: &[u8],
    ) -> Result<Share, String> {
        decrypt_share(&self.bytes, recipient_sk, sender_pk, context).map(Share::from_scalar)
    }

    pub(crate) fn to_vec(self) -> Vec<u8> {
        self.bytes.to_vec()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct JointPublicKey {
    point: BjjPoint,
}

impl JointPublicKey {
    pub(crate) fn from_constant_commitments(commitments: &[BjjPoint]) -> Self {
        Self {
            point: compute_joint_public_key(commitments),
        }
    }

    pub(crate) fn to_bytes(self) -> [u8; BJJ_PK_BYTES] {
        self.point
            .to_bytes()
            .try_into()
            .expect("BJJ joint public key must serialize to 64 bytes")
    }
}

// ── BjjScalar <-> bytes helpers ──────────────────────────────────────────────

pub fn bjj_scalar_to_le_bytes(s: BjjScalar) -> [u8; BJJ_SCALAR_BYTES] {
    let v = s.into_bigint().to_bytes_le();
    let mut out = [0u8; BJJ_SCALAR_BYTES];
    let len = v.len().min(BJJ_SCALAR_BYTES);
    out[..len].copy_from_slice(&v[..len]);
    out
}

pub fn parse_bjj_scalar(bytes: &[u8], label: &str) -> Result<BjjScalar, String> {
    let array: [u8; BJJ_SCALAR_BYTES] = bytes
        .try_into()
        .map_err(|_| format!("{label} must be {BJJ_SCALAR_BYTES} bytes"))?;
    let s = BjjScalar::from_le_bytes_mod_order(&array);
    if bjj_scalar_to_le_bytes(s) != array {
        return Err(format!("{label} is not a canonical BJJ scalar field element"));
    }
    Ok(s)
}

/// Converts a BjjScalar to BN254 Fr for tally compatibility.
///
/// Safe because BJJ subgroup order < BN254 Fr order, so the integer value
/// always fits without reduction.
pub fn bjj_scalar_to_fr(s: BjjScalar) -> Fr {
    Fr::from_le_bytes_mod_order(&bjj_scalar_to_le_bytes(s))
}

// ── Curve point multiplication with BjjScalar ────────────────────────────────

/// Multiplies a Baby JubJub point by a BjjScalar (correct scalar field).
pub(crate) fn point_mul(point: BjjPoint, scalar: BjjScalar) -> BjjPoint {
    let (x, y) = point.to_tuple();
    let affine = EdwardsAffine::new_unchecked(x, y);
    let proj: EdwardsProjective = affine.into();
    let result = proj.mul_bigint(scalar.into_bigint()).into_affine();
    BjjPoint::new(result.x, result.y)
}

// ── Polynomial & Commitments ─────────────────────────────────────────────────

/// Evaluates the polynomial at a given 1-indexed trustee position using
/// Horner's method:  `f(x) = a_0 + x·(a_1 + x·(a_2 + ...))`
pub fn evaluate_share(coeffs: &[BjjScalar], trustee_index: u32) -> Result<BjjScalar, String> {
    if trustee_index == 0 {
        return Err("trustee_index must be >= 1 (1-indexed)".into());
    }
    let x = BjjScalar::from(trustee_index as u64);
    let mut result = BjjScalar::zero();
    for coeff in coeffs.iter().rev() {
        result = result * x + *coeff;
    }
    Ok(result)
}

/// Verifies a received share against the sender's public commitments.
///
/// Checks:  `share · G == Σ_k  C_k · x^k`  where arithmetic is in BjjScalar.
pub fn verify_share(
    share: BjjScalar,
    recipient_index: u32,
    commitments: &[BjjPoint],
) -> Result<bool, String> {
    if recipient_index == 0 {
        return Err("recipient_index must be >= 1".into());
    }
    if commitments.is_empty() {
        return Err("commitments cannot be empty".into());
    }
    let lhs = point_mul(BjjPoint::generator(), share);

    let x = BjjScalar::from(recipient_index as u64);
    let mut rhs = BjjPoint::identity();
    let mut x_power = BjjScalar::from(1u64);
    for commitment in commitments.iter() {
        rhs = rhs.add(point_mul(*commitment, x_power));
        x_power *= x;
    }

    Ok(lhs == rhs)
}

/// Computes the joint (aggregate) public key from the constant-term
/// commitments of all trustees: `PK = Σ_i  C_{i,0}`.
pub fn compute_joint_public_key(constant_commitments: &[BjjPoint]) -> BjjPoint {
    constant_commitments
        .iter()
        .fold(BjjPoint::identity(), |acc, c| acc.add(*c))
}

// ── Share Encryption (ECDH + SHA-256 KDF + XOR + HMAC) ───────────────────────

fn derive_keys(
    shared_point: BjjPoint,
    nonce: &[u8; NONCE_BYTES],
    context: &[u8],
) -> ([u8; 32], [u8; 32]) {
    let sp_bytes = shared_point.to_bytes();
    let ikm = {
        let mut h = Sha256::new();
        h.update(&sp_bytes);
        h.update(nonce);
        h.update(context);
        h.finalize()
    };
    let enc_key = {
        let mut h = Sha256::new();
        h.update(b"dkg-enc");
        h.update(ikm);
        h.finalize()
    };
    let mac_key = {
        let mut h = Sha256::new();
        h.update(b"dkg-mac");
        h.update(ikm);
        h.finalize()
    };
    (enc_key.into(), mac_key.into())
}

fn compute_mac(
    mac_key: &[u8; 32],
    nonce: &[u8; NONCE_BYTES],
    ciphertext: &[u8; BJJ_SCALAR_BYTES],
) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(mac_key);
    h.update(nonce);
    h.update(ciphertext);
    h.finalize().into()
}

/// Encrypts a BjjScalar share for transport via the relay.
///
/// Uses static-static ECDH on BabyJubJub.  The ECDH keys are BN254 Fr
/// scalars (matching the existing operational keypair format).
///
/// Output: `nonce(16) ‖ ciphertext(32) ‖ mac(32)` = 80 bytes.
pub fn encrypt_share(
    share: BjjScalar,
    sender_sk: Fr,
    recipient_pk: BjjPoint,
    context: &[u8],
) -> Result<Vec<u8>, String> {
    recipient_pk.validate("recipient_pk")?;

    let shared_point = recipient_pk.multiply_by(sender_sk);
    let mut nonce = [0u8; NONCE_BYTES];
    for byte in &mut nonce {
        *byte = u8::rand(&mut OsRng);
    }

    let (enc_key, mac_key) = derive_keys(shared_point, &nonce, context);

    let share_bytes = bjj_scalar_to_le_bytes(share);
    let mut ciphertext = [0u8; BJJ_SCALAR_BYTES];
    for i in 0..BJJ_SCALAR_BYTES {
        ciphertext[i] = share_bytes[i] ^ enc_key[i];
    }

    let mac = compute_mac(&mac_key, &nonce, &ciphertext);

    let mut out = Vec::with_capacity(ENCRYPTED_SHARE_BYTES);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ciphertext);
    out.extend_from_slice(&mac);
    Ok(out)
}

/// Decrypts a received share.
pub fn decrypt_share(
    encrypted: &[u8],
    recipient_sk: Fr,
    sender_pk: BjjPoint,
    context: &[u8],
) -> Result<BjjScalar, String> {
    if encrypted.len() != ENCRYPTED_SHARE_BYTES {
        return Err(format!(
            "encrypted share must be {ENCRYPTED_SHARE_BYTES} bytes, got {}",
            encrypted.len()
        ));
    }
    sender_pk.validate("sender_pk")?;

    let shared_point = sender_pk.multiply_by(recipient_sk);

    let nonce: [u8; NONCE_BYTES] = encrypted[..NONCE_BYTES]
        .try_into()
        .map_err(|_| "nonce slice error")?;
    let ciphertext: [u8; BJJ_SCALAR_BYTES] =
        encrypted[NONCE_BYTES..NONCE_BYTES + BJJ_SCALAR_BYTES]
            .try_into()
            .map_err(|_| "ciphertext slice error")?;
    let received_mac: [u8; 32] = encrypted[NONCE_BYTES + BJJ_SCALAR_BYTES..]
        .try_into()
        .map_err(|_| "mac slice error")?;

    let (enc_key, mac_key) = derive_keys(shared_point, &nonce, context);

    let expected_mac = compute_mac(&mac_key, &nonce, &ciphertext);
    if received_mac != expected_mac {
        return Err("MAC verification failed: share may be tampered or wrong keys".into());
    }

    let mut share_bytes = [0u8; BJJ_SCALAR_BYTES];
    for i in 0..BJJ_SCALAR_BYTES {
        share_bytes[i] = ciphertext[i] ^ enc_key[i];
    }

    parse_bjj_scalar(&share_bytes, "decrypted_share")
}

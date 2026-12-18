use ark_bn254::Fr;
use ark_ec::{CurveGroup, PrimeGroup};
use ark_ed_on_bn254::{EdwardsAffine, EdwardsProjective};
use ark_ff::{BigInteger, One, PrimeField, UniformRand, Zero};
use rand::rngs::OsRng;
use std::ops::Neg;

use crate::hash::{commitment_domain_separator, hash_field_pair, nullifier_domain_separator};
use crate::{BJJ_PK_BYTES, FR_BYTES, MAX_VOTERS};

pub(crate) fn encode_canonical_fr(fr: Fr) -> [u8; FR_BYTES] {
    let v = fr.into_bigint().to_bytes_le();
    let mut out = [0u8; FR_BYTES];
    out[..v.len().min(FR_BYTES)].copy_from_slice(&v[..v.len().min(FR_BYTES)]);
    out
}

pub(crate) fn parse_canonical_fr(bytes: &[u8], label: &str) -> Result<Fr, String> {
    let array: [u8; FR_BYTES] = bytes
        .try_into()
        .map_err(|_| format!("{label} must be {FR_BYTES} bytes"))?;
    let field_element = Fr::from_le_bytes_mod_order(&array);
    if encode_canonical_fr(field_element) != array {
        return Err(format!("{label} is not a canonical BN254 field element"));
    }
    Ok(field_element)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct BjjPoint {
    x: Fr,
    y: Fr,
}

impl BjjPoint {
    pub(crate) fn new(x: Fr, y: Fr) -> Self {
        Self { x, y }
    }

    pub(crate) fn from_tuple(coords: (Fr, Fr)) -> Self {
        Self::new(coords.0, coords.1)
    }

    pub(crate) fn to_tuple(self) -> (Fr, Fr) {
        (self.x, self.y)
    }

    fn as_affine(self) -> EdwardsAffine {
        EdwardsAffine::new_unchecked(self.x, self.y)
    }

    pub(crate) fn generator() -> Self {
        let g = EdwardsProjective::generator().into_affine();
        Self::new(g.x, g.y)
    }

    pub(crate) fn identity() -> Self {
        Self::new(Fr::zero(), Fr::one())
    }

    pub(crate) fn add(self, other: Self) -> Self {
        let lhs: EdwardsProjective = self.as_affine().into();
        let rhs: EdwardsProjective = other.as_affine().into();
        let sum = (lhs + rhs).into_affine();
        Self::new(sum.x, sum.y)
    }

    pub(crate) fn subtract(self, other: Self) -> Self {
        self.add(other.negate())
    }

    pub(crate) fn multiply_by(self, scalar: Fr) -> Self {
        let point: EdwardsProjective = self.as_affine().into();
        let product = point.mul_bigint(scalar.into_bigint()).into_affine();
        Self::new(product.x, product.y)
    }

    pub(crate) fn negate(self) -> Self {
        Self::new(self.x.neg(), self.y)
    }

    pub(crate) fn validate(self, label: &str) -> Result<(), String> {
        let affine = self.as_affine();
        if !affine.is_on_curve() {
            return Err(format!("{label} is not on the Baby JubJub curve"));
        }
        if !affine.is_in_correct_subgroup_assuming_on_curve() {
            return Err(format!(
                "{label} is not in the Baby JubJub prime-order subgroup"
            ));
        }
        Ok(())
    }

    pub(crate) fn to_bytes(self) -> Vec<u8> {
        let mut out = encode_canonical_fr(self.x).to_vec();
        out.extend_from_slice(&encode_canonical_fr(self.y));
        out
    }

    pub(crate) fn parse_bytes(bytes: &[u8], label: &str) -> Result<Self, String> {
        if bytes.len() != BJJ_PK_BYTES {
            return Err(format!("{label} must be 64 bytes (pk.x || pk.y)"));
        }
        let point = Self::new(
            parse_canonical_fr(&bytes[..FR_BYTES], &format!("{label}.x"))?,
            parse_canonical_fr(&bytes[FR_BYTES..], &format!("{label}.y"))?,
        );
        point.validate(label)?;
        Ok(point)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct BjjPublicKey {
    point: BjjPoint,
}

impl BjjPublicKey {
    pub(crate) fn from_secret_key(secret: BjjSecretKey) -> Self {
        Self {
            point: BjjPoint::generator().multiply_by(secret.scalar()),
        }
    }

    pub(crate) fn parse_bytes(bytes: &[u8], label: &str) -> Result<Self, String> {
        Ok(Self {
            point: BjjPoint::parse_bytes(bytes, label)?,
        })
    }

    pub(crate) fn to_tuple(self) -> (Fr, Fr) {
        self.point.to_tuple()
    }

    pub(crate) fn to_point(self) -> BjjPoint {
        self.point
    }

    pub(crate) fn to_bytes(self) -> Vec<u8> {
        self.point.to_bytes()
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct BjjSecretKey {
    scalar: Fr,
}

impl BjjSecretKey {
    pub(crate) fn from_scalar(scalar: Fr) -> Self {
        Self { scalar }
    }

    pub(crate) fn try_from_le_bytes(bytes: &[u8], label: &str) -> Result<Self, String> {
        Ok(Self::from_scalar(parse_canonical_fr(bytes, label)?))
    }

    pub(crate) fn random() -> Self {
        loop {
            let candidate = Fr::rand(&mut OsRng);
            if !candidate.is_zero() {
                return Self::from_scalar(candidate);
            }
        }
    }

    pub(crate) fn scalar(self) -> Fr {
        self.scalar
    }

    pub(crate) fn to_le_bytes(self) -> [u8; FR_BYTES] {
        encode_canonical_fr(self.scalar)
    }

    pub(crate) fn public_key(self) -> BjjPublicKey {
        BjjPublicKey::from_secret_key(self)
    }

    pub(crate) fn election_commitment(self, election_id: Fr) -> Fr {
        let scoped_secret = hash_field_pair(election_id, self.scalar);
        hash_field_pair(commitment_domain_separator(), scoped_secret)
    }

    pub(crate) fn vote_nullifier(self, election_id: Fr) -> Fr {
        let scoped_secret = hash_field_pair(election_id, self.scalar);
        hash_field_pair(nullifier_domain_separator(), scoped_secret)
    }
}

pub(crate) fn ensure_valid_leaf_set(leaves: &[Fr]) -> Result<(), String> {
    if leaves.is_empty() {
        return Err("commitments cannot be empty".into());
    }
    if leaves.len() > MAX_VOTERS {
        return Err(format!(
            "too many commitments: got {}, MAX_VOTERS={MAX_VOTERS}",
            leaves.len()
        ));
    }
    Ok(())
}

pub(crate) fn ensure_distinct_field_elements(xs: &[Fr], label: &str) -> Result<(), String> {
    use std::collections::HashSet;

    let mut seen = HashSet::with_capacity(xs.len());
    for x in xs {
        if !seen.insert(encode_canonical_fr(*x)) {
            return Err(format!("{label} contains duplicate field elements"));
        }
    }
    Ok(())
}

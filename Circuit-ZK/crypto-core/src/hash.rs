use ark_bn254::Fr;
use ark_ff::{PrimeField, Zero};
use ark_r1cs_std::fields::fp::FpVar;
use sha2::{Digest, Sha256};
use std::sync::OnceLock;
use zkhash::{
    ark_ff::{BigInteger as ZkBigInteger, PrimeField as ZkPrimeField},
    fields::bn256::FpBN256,
    poseidon2::poseidon2_instance_bn256::{MAT_DIAG3_M_1, RC3},
};

const COMMITMENT_DOMAIN_LABEL: &[u8] = b"pti.commitment.v2";
const NULLIFIER_DOMAIN_LABEL: &[u8] = b"pti.nullifier.v2";
const WIDTH: usize = 3;
const FULL_ROUNDS_PER_SIDE: usize = 4;
const PARTIAL_ROUNDS: usize = 56;

struct Poseidon2Params {
    diag: [Fr; WIDTH],
    rc: Vec<[Fr; WIDTH]>,
}

fn params() -> &'static Poseidon2Params {
    static PARAMS: OnceLock<Poseidon2Params> = OnceLock::new();
    PARAMS.get_or_init(|| Poseidon2Params {
        diag: [
            fr_from_zkhash(&MAT_DIAG3_M_1[0]),
            fr_from_zkhash(&MAT_DIAG3_M_1[1]),
            fr_from_zkhash(&MAT_DIAG3_M_1[2]),
        ],
        rc: RC3
            .iter()
            .map(|row| {
                [
                    fr_from_zkhash(&row[0]),
                    fr_from_zkhash(&row[1]),
                    fr_from_zkhash(&row[2]),
                ]
            })
            .collect(),
    })
}

fn fr_from_zkhash(value: &FpBN256) -> Fr {
    Fr::from_be_bytes_mod_order(&(*value).into_bigint().to_bytes_be())
}

fn label_to_field(label: &[u8]) -> Fr {
    Fr::from_le_bytes_mod_order(&Sha256::digest(label))
}

pub(crate) fn commitment_domain_separator() -> Fr {
    static DOMAIN: OnceLock<Fr> = OnceLock::new();
    *DOMAIN.get_or_init(|| label_to_field(COMMITMENT_DOMAIN_LABEL))
}

pub(crate) fn nullifier_domain_separator() -> Fr {
    static DOMAIN: OnceLock<Fr> = OnceLock::new();
    *DOMAIN.get_or_init(|| label_to_field(NULLIFIER_DOMAIN_LABEL))
}

fn sbox(x: Fr) -> Fr {
    let x2 = x * x;
    let x4 = x2 * x2;
    x4 * x
}

fn sbox_var(x: &FpVar<Fr>) -> FpVar<Fr> {
    let x2 = x * x;
    let x4 = &x2 * &x2;
    &x4 * x
}

fn external_mix(state: &mut [Fr; WIDTH]) {
    let sum = state[0] + state[1] + state[2];
    for x in state.iter_mut() {
        *x += sum;
    }
}

fn external_mix_var(state: &mut [FpVar<Fr>; WIDTH]) {
    let sum = &state[0] + &state[1] + &state[2];
    for x in state.iter_mut() {
        *x += &sum;
    }
}

fn internal_mix(state: &mut [Fr; WIDTH], diag: &[Fr; WIDTH]) {
    let sum = state[0] + state[1] + state[2];
    for (x, d) in state.iter_mut().zip(diag.iter()) {
        *x = (*x * *d) + sum;
    }
}

fn internal_mix_var(state: &mut [FpVar<Fr>; WIDTH], diag: &[Fr; WIDTH]) {
    let sum = &state[0] + &state[1] + &state[2];
    for (x, d) in state.iter_mut().zip(diag.iter()) {
        *x *= *d;
        *x += &sum;
    }
}

pub(crate) fn hash_field_pair(left: Fr, right: Fr) -> Fr {
    let params = params();
    let partial_end = FULL_ROUNDS_PER_SIDE + PARTIAL_ROUNDS;
    let mut state = [left, right, Fr::zero()];
    external_mix(&mut state);

    for rc in &params.rc[..FULL_ROUNDS_PER_SIDE] {
        state[0] = sbox(state[0] + rc[0]);
        state[1] = sbox(state[1] + rc[1]);
        state[2] = sbox(state[2] + rc[2]);
        external_mix(&mut state);
    }

    for rc in &params.rc[FULL_ROUNDS_PER_SIDE..partial_end] {
        state[0] = sbox(state[0] + rc[0]);
        internal_mix(&mut state, &params.diag);
    }

    for rc in &params.rc[partial_end..] {
        state[0] = sbox(state[0] + rc[0]);
        state[1] = sbox(state[1] + rc[1]);
        state[2] = sbox(state[2] + rc[2]);
        external_mix(&mut state);
    }

    state[0]
}

pub(crate) fn hash_field_pair_gadget(left: &FpVar<Fr>, right: &FpVar<Fr>) -> FpVar<Fr> {
    let params = params();
    let partial_end = FULL_ROUNDS_PER_SIDE + PARTIAL_ROUNDS;
    let mut state = [left.clone(), right.clone(), FpVar::Constant(Fr::zero())];
    external_mix_var(&mut state);

    for rc in &params.rc[..FULL_ROUNDS_PER_SIDE] {
        let next0 = &state[0] + rc[0];
        let next1 = &state[1] + rc[1];
        let next2 = &state[2] + rc[2];
        state[0] = sbox_var(&next0);
        state[1] = sbox_var(&next1);
        state[2] = sbox_var(&next2);
        external_mix_var(&mut state);
    }

    for rc in &params.rc[FULL_ROUNDS_PER_SIDE..partial_end] {
        let next0 = &state[0] + rc[0];
        state[0] = sbox_var(&next0);
        internal_mix_var(&mut state, &params.diag);
    }

    for rc in &params.rc[partial_end..] {
        let next0 = &state[0] + rc[0];
        let next1 = &state[1] + rc[1];
        let next2 = &state[2] + rc[2];
        state[0] = sbox_var(&next0);
        state[1] = sbox_var(&next1);
        state[2] = sbox_var(&next2);
        external_mix_var(&mut state);
    }

    let [result, _, _] = state;
    result
}

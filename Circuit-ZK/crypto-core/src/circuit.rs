use ark_bn254::Fr;
use ark_ec::{CurveGroup, PrimeGroup};
use ark_ed_on_bn254::{constraints::EdwardsVar, EdwardsAffine, EdwardsProjective};
use ark_ff::{One, Zero};
use ark_r1cs_std::{fields::fp::FpVar, prelude::*};
use ark_relations::r1cs::{ConstraintSynthesizer, ConstraintSystemRef, SynthesisError};

use crate::hash::{
    commitment_domain_separator, hash_field_pair_gadget, nullifier_domain_separator,
};
use crate::{CIRCUIT_MERKLE_DEPTH, VOTES_PER_VOTER};

pub(crate) fn commitment_from_secret_gadget(
    election_id: &FpVar<Fr>,
    secret: &FpVar<Fr>,
) -> FpVar<Fr> {
    let scoped_secret = hash_field_pair_gadget(election_id, secret);
    hash_field_pair_gadget(
        &FpVar::constant(commitment_domain_separator()),
        &scoped_secret,
    )
}

fn nullifier_from_secret_gadget(election_id: &FpVar<Fr>, secret: &FpVar<Fr>) -> FpVar<Fr> {
    let scoped_secret = hash_field_pair_gadget(election_id, secret);
    hash_field_pair_gadget(
        &FpVar::constant(nullifier_domain_separator()),
        &scoped_secret,
    )
}

#[derive(Clone, Copy)]
pub(crate) struct VotePayload<const K: usize> {
    pub(crate) vote: [bool; K],
    pub(crate) randomness: [Fr; K],
    pub(crate) r_points: [(Fr, Fr); K],
    pub(crate) c_points: [(Fr, Fr); K],
}

pub(crate) struct VoterCircuit<const K: usize> {
    sk: Option<Fr>,
    siblings: Option<Vec<Fr>>,
    dirs: Option<Vec<bool>>,
    tally_pk: Option<(Fr, Fr)>,
    merkle_root: Option<Fr>,
    nullifier: Option<Fr>,
    election_id: Option<Fr>,
    vote_payload: Option<VotePayload<K>>,
}

impl<const K: usize> VoterCircuit<K> {
    pub(crate) fn membership(
        sk: Fr,
        siblings: Vec<Fr>,
        dirs: Vec<bool>,
        merkle_root: Fr,
        nullifier: Fr,
        election_id: Fr,
    ) -> Self {
        Self {
            sk: Some(sk),
            siblings: Some(siblings),
            dirs: Some(dirs),
            tally_pk: None,
            merkle_root: Some(merkle_root),
            nullifier: Some(nullifier),
            election_id: Some(election_id),
            vote_payload: None,
        }
    }

    pub(crate) fn with_vote(
        sk: Fr,
        siblings: Vec<Fr>,
        dirs: Vec<bool>,
        merkle_root: Fr,
        nullifier: Fr,
        election_id: Fr,
        tally_pk: (Fr, Fr),
        vote_payload: VotePayload<K>,
    ) -> Self {
        Self {
            sk: Some(sk),
            siblings: Some(siblings),
            dirs: Some(dirs),
            tally_pk: Some(tally_pk),
            merkle_root: Some(merkle_root),
            nullifier: Some(nullifier),
            election_id: Some(election_id),
            vote_payload: Some(vote_payload),
        }
    }
}

fn enforce_vote_constraints<const K: usize>(
    cs: ConstraintSystemRef<Fr>,
    tally_pk_var: &EdwardsVar,
    vote_payload: &VotePayload<K>,
) -> Result<(), SynthesisError> {
    let VotePayload {
        vote,
        randomness,
        r_points,
        c_points,
    } = *vote_payload;

    let vote: [Boolean<Fr>; K] = (0..K)
        .map(|j| Boolean::new_witness(cs.clone(), || Ok(vote[j])))
        .collect::<Result<Vec<_>, _>>()?
        .try_into()
        .map_err(|_| SynthesisError::AssignmentMissing)?;

    let rand_vars: [FpVar<Fr>; K] = (0..K)
        .map(|j| FpVar::new_witness(cs.clone(), || Ok(randomness[j])))
        .collect::<Result<Vec<_>, _>>()?
        .try_into()
        .map_err(|_| SynthesisError::AssignmentMissing)?;

    let mut pub_r: Vec<(FpVar<Fr>, FpVar<Fr>)> = Vec::with_capacity(K);
    let mut pub_c: Vec<(FpVar<Fr>, FpVar<Fr>)> = Vec::with_capacity(K);
    for j in 0..K {
        let rx = FpVar::new_input(cs.clone(), || Ok(r_points[j].0))?;
        let ry = FpVar::new_input(cs.clone(), || Ok(r_points[j].1))?;
        let cx = FpVar::new_input(cs.clone(), || Ok(c_points[j].0))?;
        let cy = FpVar::new_input(cs.clone(), || Ok(c_points[j].1))?;
        pub_r.push((rx, ry));
        pub_c.push((cx, cy));
    }

    let vote_sum = vote.iter().fold(FpVar::constant(Fr::zero()), |acc, bit| {
        acc + FpVar::from(bit.clone())
    });
    vote_sum.enforce_equal(&FpVar::constant(Fr::from(VOTES_PER_VOTER as u64)))?;

    let id_affine = EdwardsAffine::new_unchecked(Fr::zero(), Fr::one());
    let id_var = EdwardsVar::new_constant(cs.clone(), id_affine)?;
    let gen_var = EdwardsVar::new_constant(cs, EdwardsProjective::generator().into_affine())?;

    for j in 0..K {
        let r_bits = rand_vars[j].to_bits_le()?;

        let r_point_computed = gen_var.scalar_mul_le(r_bits.iter())?;
        r_point_computed.x.enforce_equal(&pub_r[j].0)?;
        r_point_computed.y.enforce_equal(&pub_r[j].1)?;

        let r_pk = tally_pk_var.scalar_mul_le(r_bits.iter())?;
        let v_g = vote[j].select(&gen_var, &id_var)?;
        let c_point_computed = &r_pk + &v_g;
        c_point_computed.x.enforce_equal(&pub_c[j].0)?;
        c_point_computed.y.enforce_equal(&pub_c[j].1)?;
    }

    Ok(())
}

impl<const K: usize> ConstraintSynthesizer<Fr> for VoterCircuit<K> {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        let sk = FpVar::new_witness(cs.clone(), || {
            self.sk.ok_or(SynthesisError::AssignmentMissing)
        })?;

        let siblings: Vec<FpVar<Fr>> = (0..CIRCUIT_MERKLE_DEPTH)
            .map(|i| {
                FpVar::new_witness(cs.clone(), || {
                    self.siblings
                        .as_ref()
                        .and_then(|s| s.get(i).copied())
                        .ok_or(SynthesisError::AssignmentMissing)
                })
            })
            .collect::<Result<_, _>>()?;

        let dirs: Vec<Boolean<Fr>> = (0..CIRCUIT_MERKLE_DEPTH)
            .map(|i| {
                Boolean::new_witness(cs.clone(), || {
                    self.dirs
                        .as_ref()
                        .and_then(|d| d.get(i).copied())
                        .ok_or(SynthesisError::AssignmentMissing)
                })
            })
            .collect::<Result<_, _>>()?;

        let tally_pk_var = if K > 0 {
            let tally_pk = self.tally_pk.ok_or(SynthesisError::AssignmentMissing)?;
            Some(EdwardsVar::new_variable(
                cs.clone(),
                || Ok(EdwardsAffine::new(tally_pk.0, tally_pk.1)),
                AllocationMode::Input,
            )?)
        } else {
            None
        };

        let pub_root = FpVar::new_input(cs.clone(), || {
            self.merkle_root.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let pub_nullifier = FpVar::new_input(cs.clone(), || {
            self.nullifier.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let pub_election_id = FpVar::new_input(cs.clone(), || {
            self.election_id.ok_or(SynthesisError::AssignmentMissing)
        })?;

        let leaf = commitment_from_secret_gadget(&pub_election_id, &sk);

        let mut cur = leaf;
        for i in 0..CIRCUIT_MERKLE_DEPTH {
            let sib = &siblings[i];
            let dir = &dirs[i];
            let left = dir.select(sib, &cur)?;
            let right = dir.select(&cur, sib)?;
            cur = hash_field_pair_gadget(&left, &right);
        }
        cur.enforce_equal(&pub_root)?;

        let computed_nullifier = nullifier_from_secret_gadget(&pub_election_id, &sk);
        computed_nullifier.enforce_equal(&pub_nullifier)?;

        if let Some(vote_payload) = self.vote_payload {
            let tally_pk_var = tally_pk_var.ok_or(SynthesisError::AssignmentMissing)?;
            enforce_vote_constraints(cs, &tally_pk_var, &vote_payload)?;
        } else if K > 0 {
            return Err(SynthesisError::AssignmentMissing);
        }

        Ok(())
    }
}

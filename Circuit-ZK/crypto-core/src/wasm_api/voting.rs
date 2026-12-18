use ark_bn254::{Bn254, Fr};
use ark_ff::Zero;
use ark_groth16::{Groth16, Proof as Groth16Proof};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use ark_snark::SNARK;
use js_sys::{Array, Object};
use rand::rngs::OsRng;
use wasm_bindgen::prelude::*;

use crate::circuit::{VotePayload, VoterCircuit};
use crate::codec::{
    deserialize_pk, deserialize_vk, encode_fixed_bytes, encode_len_prefix, export_vk_to_solidity,
    parse_tally_sums, serialize_pk, serialize_vk, MembershipWitnessInputs, VoteKeysBundle,
    VoteProofBundle,
};
use crate::dkg::{bjj_scalar_to_le_bytes, parse_bjj_scalar, BjjScalar};
use crate::primitives::{encode_canonical_fr, BjjPoint, BjjPublicKey, BjjSecretKey};
use crate::tally::{
    combine_partials_and_decrypt, encrypt_vote, shamir_lagrange_coeffs_bjj, shamir_split,
    try_decrypt_tally,
};
use crate::{BJJ_PK_BYTES, CIRCUIT_MERKLE_DEPTH, FR_BYTES, NUM_CANDIDATES, VOTES_PER_VOTER};

use super::election::ElectionPackage;
use super::identity::Identity;
use super::{js_error, js_set, MerkleRoot, Nullifier, VoteId};

#[wasm_bindgen]
pub struct VotePacket {
    bundle: Vec<u8>,
}

impl VotePacket {
    fn parsed(&self) -> Result<VoteProofBundle, JsValue> {
        VoteProofBundle::parse(&self.bundle, NUM_CANDIDATES).map_err(js_error)
    }
}

#[wasm_bindgen]
impl VotePacket {
    #[wasm_bindgen(constructor)]
    pub fn new(bundle: &[u8]) -> Result<Self, JsValue> {
        VoteProofBundle::parse(bundle, NUM_CANDIDATES).map_err(js_error)?;
        Ok(Self {
            bundle: bundle.to_vec(),
        })
    }

    #[wasm_bindgen(js_name = fromBundle)]
    pub fn from_bundle(bundle: &[u8]) -> Result<Self, JsValue> {
        Self::new(bundle)
    }

    pub fn bundle(&self) -> Vec<u8> {
        self.bundle.clone()
    }

    pub fn proof(&self) -> Result<Vec<u8>, JsValue> {
        Ok(self.parsed()?.proof_bytes)
    }

    #[wasm_bindgen(js_name = encryptedBallot)]
    pub fn encrypted_ballot(&self) -> Result<Vec<u8>, JsValue> {
        Ok(self.parsed()?.encrypted_ballot_bytes())
    }

    #[wasm_bindgen(js_name = publicInputs)]
    pub fn public_inputs(&self) -> Result<Vec<u8>, JsValue> {
        Ok(self.parsed()?.public_inputs_bytes())
    }

    #[wasm_bindgen(js_name = merkleRoot)]
    pub fn merkle_root(&self) -> Result<Vec<u8>, JsValue> {
        Ok(self.parsed()?.merkle_root.to_vec())
    }

    #[wasm_bindgen(js_name = merkleRootValue)]
    pub fn merkle_root_value(&self) -> Result<MerkleRoot, JsValue> {
        Ok(MerkleRoot::from_bytes(self.parsed()?.merkle_root))
    }

    pub fn nullifier(&self) -> Result<Vec<u8>, JsValue> {
        Ok(self.parsed()?.nullifier.to_vec())
    }

    #[wasm_bindgen(js_name = nullifierValue)]
    pub fn nullifier_value(&self) -> Result<Nullifier, JsValue> {
        Ok(Nullifier::from_bytes(self.parsed()?.nullifier))
    }

    #[wasm_bindgen(js_name = protocolElectionId)]
    pub fn protocol_election_id(&self) -> Result<Vec<u8>, JsValue> {
        Ok(self.parsed()?.election_id.to_vec())
    }

    #[wasm_bindgen(js_name = protocolElectionIdValue)]
    pub fn protocol_election_id_value(&self) -> Result<VoteId, JsValue> {
        Ok(VoteId::from_bytes(self.parsed()?.election_id))
    }

    #[wasm_bindgen(js_name = exportContractCall)]
    pub fn export_contract_call(&self) -> Result<String, JsValue> {
        self.parsed()?.export_contract_call().map_err(js_error)
    }

    #[wasm_bindgen(js_name = toSubmissionPayload)]
    pub fn to_submission_payload(
        &self,
        spec_version: &str,
        protocol_election_id: &str,
    ) -> Result<JsValue, JsValue> {
        let parsed = self.parsed()?;
        let payload = Object::new();
        js_set(&payload, "specVersion", JsValue::from_str(spec_version))?;
        js_set(&payload, "protocolElectionId", JsValue::from_str(protocol_election_id))?;
        js_set(
            &payload,
            "merkleRoot",
            JsValue::from_str(&encode_fixed_bytes(&parsed.merkle_root)),
        )?;
        js_set(
            &payload,
            "nullifier",
            JsValue::from_str(&encode_fixed_bytes(&parsed.nullifier)),
        )?;
        js_set(
            &payload,
            "tallyPublicKey",
            JsValue::from_str(&format!(
                "0x{}",
                hex::encode(parsed.tally_public_key.to_bytes())
            )),
        )?;
        js_set(
            &payload,
            "zkProof",
            JsValue::from_str(&format!("0x{}", hex::encode(&parsed.proof_bytes))),
        )?;

        let ciphertexts = Array::new();
        for ciphertext in &parsed.ciphertexts {
            let (rx, ry) = ciphertext.randomization_point();
            let (cx, cy) = ciphertext.masked_point();

            let r = Object::new();
            js_set(
                &r,
                "x",
                JsValue::from_str(&encode_fixed_bytes(&encode_canonical_fr(rx))),
            )?;
            js_set(
                &r,
                "y",
                JsValue::from_str(&encode_fixed_bytes(&encode_canonical_fr(ry))),
            )?;

            let c = Object::new();
            js_set(
                &c,
                "x",
                JsValue::from_str(&encode_fixed_bytes(&encode_canonical_fr(cx))),
            )?;
            js_set(
                &c,
                "y",
                JsValue::from_str(&encode_fixed_bytes(&encode_canonical_fr(cy))),
            )?;

            let value = Object::new();
            js_set(&value, "R", JsValue::from(r))?;
            js_set(&value, "C", JsValue::from(c))?;
            ciphertexts.push(&value);
        }
        js_set(&payload, "ciphertexts", JsValue::from(ciphertexts))?;

        Ok(JsValue::from(payload))
    }
}

#[wasm_bindgen]
pub struct Vote;

#[wasm_bindgen]
impl Vote {
    #[wasm_bindgen(js_name = prove)]
    pub fn prove(
        identity: &Identity,
        ballot: &[u8],
        election_package: &ElectionPackage,
    ) -> Result<VotePacket, JsValue> {
        let bundle = prove_vote_from_path(
            identity.secret_key_bytes(),
            &election_package.merkle_path.siblings_flat,
            &election_package.merkle_path.path_indices,
            &election_package.merkle_path.merkle_root,
            &election_package.election_id,
            ballot,
            &election_package.vote_keys_bundle,
        )?;
        Ok(VotePacket { bundle })
    }

    #[wasm_bindgen(js_name = verify)]
    pub fn verify(vote_packet: &VotePacket, election_package: &ElectionPackage) -> bool {
        let Ok(proof) = VoteProofBundle::parse(&vote_packet.bundle, NUM_CANDIDATES) else {
            return false;
        };
        if proof.election_id != election_package.election_id
            || proof.merkle_root != election_package.merkle_path.merkle_root
        {
            return false;
        }

        verify_vote_bundle(&vote_packet.bundle, &election_package.vote_keys_bundle)
    }

    /// Verify a vote packet using only the election's public vote-keys bundle.
    /// Used by off-chain pre-flight verifiers (e.g. the relayer) that have no
    /// access to a voter's personal Merkle path but need to check the Groth16
    /// proof before spending gas on-chain.
    #[wasm_bindgen(js_name = verifyBundle)]
    pub fn verify_bundle(vote_packet: &VotePacket, vote_keys_bundle: &[u8]) -> bool {
        verify_vote_bundle(&vote_packet.bundle, vote_keys_bundle)
    }
}

#[wasm_bindgen]
pub struct MembershipSetup;

#[wasm_bindgen]
impl MembershipSetup {
    #[wasm_bindgen(js_name = create)]
    pub fn create() -> Result<Vec<u8>, JsValue> {
        setup_membership_keys()
    }
}

#[wasm_bindgen]
pub struct VoteSetup;

#[wasm_bindgen]
impl VoteSetup {
    #[wasm_bindgen(js_name = create)]
    pub fn create(tally_pk_bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
        setup_vote_keys(tally_pk_bytes)
    }

    #[wasm_bindgen(js_name = votesPerVoter)]
    pub fn votes_per_voter() -> u32 {
        VOTES_PER_VOTER as u32
    }
}

#[wasm_bindgen]
pub struct Contract;

#[wasm_bindgen]
impl Contract {
    #[wasm_bindgen(js_name = generateVerifier)]
    pub fn generate_verifier(vote_keys_bundle: &[u8]) -> Result<Vec<u8>, JsValue> {
        generate_verifier_source(vote_keys_bundle)
    }
}

fn setup_membership_keys() -> Result<Vec<u8>, JsValue> {
    let dummy_leaf = BjjSecretKey::from_scalar(Fr::from(1u64)).election_commitment(Fr::from(1u64));
    let dummy = VoterCircuit::<0>::membership(
        Fr::from(1u64),
        vec![dummy_leaf; CIRCUIT_MERKLE_DEPTH],
        vec![false; CIRCUIT_MERKLE_DEPTH],
        Fr::zero(),
        Fr::zero(),
        Fr::from(1u64),
    );
    let (pk, vk) = Groth16::<Bn254>::circuit_specific_setup(dummy, &mut OsRng)
        .map_err(|e| JsValue::from_str(&format!("Groth16 setup failed: {e}")))?;

    let pk = serialize_pk(&pk).map_err(js_error)?;
    let vk = serialize_vk(&vk).map_err(js_error)?;
    let mut out = encode_len_prefix(pk.len(), "proving key length")
        .map_err(js_error)?
        .to_vec();
    out.extend_from_slice(&pk);
    out.extend_from_slice(&vk);
    Ok(out)
}

#[wasm_bindgen]
pub struct Tally;

impl Default for Tally {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl Tally {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self
    }

    #[wasm_bindgen(js_name = generateKeyPair)]
    pub fn generate_key_pair(&self) -> Vec<u8> {
        let secret_key = BjjSecretKey::random();
        let mut out = secret_key.to_le_bytes().to_vec();
        out.extend_from_slice(&secret_key.public_key().to_bytes());
        out
    }

    #[wasm_bindgen(js_name = splitSecretKey)]
    pub fn split_secret_key(&self, sk_bytes: &[u8], t: u32, n: u32) -> Result<Vec<u8>, JsValue> {
        let secret_key = BjjSecretKey::try_from_le_bytes(sk_bytes, "sk_bytes").map_err(js_error)?;
        let shares = shamir_split(secret_key.scalar(), t as usize, n as usize).map_err(js_error)?;
        let mut out = Vec::with_capacity(shares.len() * BJJ_PK_BYTES);
        for (x, y) in &shares {
            out.extend_from_slice(&encode_canonical_fr(*x));
            out.extend_from_slice(&encode_canonical_fr(*y));
        }
        Ok(out)
    }

    #[wasm_bindgen(js_name = computeLagrangeCoeffs)]
    pub fn compute_lagrange_coeffs(&self, auth_indices_flat: &[u8]) -> Result<Vec<u8>, JsValue> {
        if auth_indices_flat.len() % FR_BYTES != 0 {
            return Err(js_error(format!(
                "auth_indices_flat must be a multiple of {FR_BYTES} bytes",
            )));
        }
        let xs: Vec<BjjScalar> = (0..auth_indices_flat.len() / FR_BYTES)
            .map(|i| {
                let start = i * FR_BYTES;
                parse_bjj_scalar(&auth_indices_flat[start..start + FR_BYTES], "auth_index")
            })
            .collect::<Result<_, _>>()
            .map_err(js_error)?;
        let coeffs = shamir_lagrange_coeffs_bjj(&xs).map_err(js_error)?;
        let mut out = Vec::with_capacity(coeffs.len() * FR_BYTES);
        for coeff in &coeffs {
            out.extend_from_slice(&bjj_scalar_to_le_bytes(*coeff));
        }
        Ok(out)
    }

    pub fn decrypt(
        &self,
        sums_flat: &[u8],
        sk_tally_bytes: &[u8],
        max_voters: u32,
    ) -> Result<Vec<u8>, JsValue> {
        let secret_key =
            BjjSecretKey::try_from_le_bytes(sk_tally_bytes, "sk_tally_bytes").map_err(js_error)?;
        let sums = parse_tally_sums(sums_flat).map_err(js_error)?;
        let counts =
            try_decrypt_tally(&sums, secret_key.scalar(), max_voters as usize).map_err(js_error)?;

        let mut out = Vec::with_capacity(counts.len() * std::mem::size_of::<u64>());
        for count in counts {
            out.extend_from_slice(&count.to_le_bytes());
        }
        Ok(out)
    }

    /// Combines `t` partial decryptions per candidate using the Lagrange
    /// coefficients computed for the participating trustee indices and
    /// recovers the cleartext counts, without ever reconstructing `sk_tally`.
    ///
    /// Layout:
    /// - `sums_flat`: `candidate_count * 4 * 32` bytes (ΣR.x ‖ ΣR.y ‖ ΣC.x ‖ ΣC.y per candidate).
    /// - `partials_flat`: `participant_count * candidate_count * 64` bytes.
    ///   Participant-major: all candidates for participant 0 first, then participant 1, etc.
    /// - `lagrange_coeffs_flat`: `participant_count * 32` bytes (Fr each).
    ///
    /// Returns `candidate_count * 8` bytes (each count as little-endian `u64`).
    #[wasm_bindgen(js_name = combinePartialsAndDecrypt)]
    pub fn combine_partials_and_decrypt(
        &self,
        sums_flat: &[u8],
        partials_flat: &[u8],
        lagrange_coeffs_flat: &[u8],
        participant_count: u32,
        max_voters: u32,
    ) -> Result<Vec<u8>, JsValue> {
        let sums = parse_tally_sums(sums_flat).map_err(js_error)?;
        let candidate_count = sums.len();
        if candidate_count == 0 {
            return Err(js_error("sums_flat cannot be empty".to_string()));
        }

        let participants = participant_count as usize;
        if participants == 0 {
            return Err(js_error("participant_count must be >= 1".to_string()));
        }

        let point_bytes: usize = 2 * FR_BYTES;
        let expected_partials_len = participants * candidate_count * point_bytes;
        if partials_flat.len() != expected_partials_len {
            return Err(js_error(format!(
                "partials_flat must be {expected_partials_len} bytes (got {})",
                partials_flat.len(),
            )));
        }

        if lagrange_coeffs_flat.len() % FR_BYTES != 0 {
            return Err(js_error(format!(
                "lagrange_coeffs_flat must be a multiple of {FR_BYTES} bytes",
            )));
        }
        let lagrange_coeffs: Vec<BjjScalar> = (0..lagrange_coeffs_flat.len() / FR_BYTES)
            .map(|i| {
                let start = i * FR_BYTES;
                parse_bjj_scalar(&lagrange_coeffs_flat[start..start + FR_BYTES], "lagrange_coeff")
            })
            .collect::<Result<_, _>>()
            .map_err(js_error)?;
        if lagrange_coeffs.len() != participants {
            return Err(js_error(format!(
                "lagrange_coeffs_flat encodes {} scalars but participant_count is {participants}",
                lagrange_coeffs.len(),
            )));
        }

        let mut partials_per_participant: Vec<Vec<(Fr, Fr)>> = Vec::with_capacity(participants);
        for p in 0..participants {
            let mut per_candidate: Vec<(Fr, Fr)> = Vec::with_capacity(candidate_count);
            for c in 0..candidate_count {
                let offset = (p * candidate_count + c) * point_bytes;
                let point_bytes_slice = &partials_flat[offset..offset + point_bytes];
                let point =
                    BjjPoint::parse_bytes(point_bytes_slice, "partial_decryption").map_err(js_error)?;
                per_candidate.push(point.to_tuple());
            }
            partials_per_participant.push(per_candidate);
        }

        let counts = combine_partials_and_decrypt(
            &sums,
            &partials_per_participant,
            &lagrange_coeffs,
            max_voters as usize,
        )
        .map_err(js_error)?;

        let mut out = Vec::with_capacity(counts.len() * std::mem::size_of::<u64>());
        for count in counts {
            out.extend_from_slice(&count.to_le_bytes());
        }
        Ok(out)
    }
}

fn setup_vote_keys(tally_pk_bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
    let tally_pk = BjjPublicKey::parse_bytes(tally_pk_bytes, "tally_pk_bytes").map_err(js_error)?;
    let dummy_leaf = BjjSecretKey::from_scalar(Fr::from(1u64)).election_commitment(Fr::from(1u64));
    let generator = BjjPoint::generator().to_tuple();
    let dummy = VoterCircuit::<NUM_CANDIDATES>::with_vote(
        Fr::from(1u64),
        vec![dummy_leaf; CIRCUIT_MERKLE_DEPTH],
        vec![false; CIRCUIT_MERKLE_DEPTH],
        Fr::zero(),
        Fr::zero(),
        Fr::from(1u64),
        tally_pk.to_tuple(),
        VotePayload {
            vote: std::array::from_fn(|index| index < VOTES_PER_VOTER),
            randomness: std::array::from_fn(|_| Fr::from(1u64)),
            r_points: std::array::from_fn(|_| generator),
            c_points: std::array::from_fn(|_| generator),
        },
    );
    let (pk, vk) = Groth16::<Bn254>::circuit_specific_setup(dummy, &mut OsRng)
        .map_err(|e| JsValue::from_str(&format!("Groth16 vote setup failed: {e}")))?;

    let pk = serialize_pk(&pk).map_err(js_error)?;
    let vk = serialize_vk(&vk).map_err(js_error)?;
    let mut out =
        vec![u8::try_from(NUM_CANDIDATES)
            .map_err(|_| js_error("NUM_CANDIDATES does not fit in u8"))?];
    out.extend_from_slice(&tally_pk.to_bytes());
    out.extend_from_slice(
        &encode_len_prefix(pk.len(), "vote proving key length").map_err(js_error)?,
    );
    out.extend_from_slice(&pk);
    out.extend_from_slice(&vk);
    Ok(out)
}

fn prove_vote_from_path(
    sk_bytes: &[u8],
    siblings_flat: &[u8],
    path_indices: &[u8],
    merkle_root_bytes: &[u8],
    election_id_bytes: &[u8],
    votes_flat: &[u8],
    vote_keys_bundle: &[u8],
) -> Result<Vec<u8>, JsValue> {
    if votes_flat.len() != NUM_CANDIDATES {
        return Err(JsValue::from_str(&format!(
            "votes_flat must be {NUM_CANDIDATES} bytes (one per candidate, 0 or 1)"
        )));
    }
    let votes: [bool; NUM_CANDIDATES] = std::array::from_fn(|index| votes_flat[index] != 0);
    let true_count = votes.iter().filter(|&&value| value).count();
    if true_count != VOTES_PER_VOTER {
        return Err(JsValue::from_str(&format!(
            "ballot has {true_count} votes but VOTES_PER_VOTER={VOTES_PER_VOTER}"
        )));
    }

    let vote_keys = VoteKeysBundle::parse(vote_keys_bundle).map_err(js_error)?;
    let membership = MembershipWitnessInputs::from_path(
        sk_bytes,
        siblings_flat,
        path_indices,
        merkle_root_bytes,
        election_id_bytes,
    )
    .map_err(js_error)?;

    let (ciphertexts, randomness) =
        encrypt_vote(&votes, vote_keys.tally_public_key).map_err(js_error)?;
    let rand_arr: [Fr; NUM_CANDIDATES] = std::array::from_fn(|index| randomness[index]);
    let r_arr: [(Fr, Fr); NUM_CANDIDATES] =
        std::array::from_fn(|index| ciphertexts[index].randomization_point());
    let c_arr: [(Fr, Fr); NUM_CANDIDATES] =
        std::array::from_fn(|index| ciphertexts[index].masked_point());

    let circuit = VoterCircuit::<NUM_CANDIDATES>::with_vote(
        membership.voter_secret.scalar(),
        membership.siblings,
        membership.dirs,
        membership.merkle_root,
        membership.nullifier,
        membership.election_id,
        vote_keys.tally_public_key.to_tuple(),
        VotePayload {
            vote: votes,
            randomness: rand_arr,
            r_points: r_arr,
            c_points: c_arr,
        },
    );

    let groth_pk = deserialize_pk(&vote_keys.pk_bytes).map_err(js_error)?;
    let proof = Groth16::<Bn254>::prove(&groth_pk, circuit, &mut OsRng)
        .map_err(|e| JsValue::from_str(&format!("Vote prove failed: {e}")))?;

    let mut proof_bytes = Vec::new();
    proof
        .serialize_compressed(&mut proof_bytes)
        .map_err(|e| JsValue::from_str(&format!("Proof serialisation failed: {e}")))?;

    let mut out = encode_len_prefix(proof_bytes.len(), "vote proof length")
        .map_err(js_error)?
        .to_vec();
    out.extend_from_slice(&proof_bytes);
    out.extend_from_slice(&vote_keys.tally_public_key.to_bytes());
    out.extend_from_slice(&encode_canonical_fr(membership.merkle_root));
    out.extend_from_slice(&encode_canonical_fr(membership.nullifier));
    out.extend_from_slice(election_id_bytes);
    for ciphertext in &ciphertexts {
        ciphertext.append_bytes(&mut out);
    }
    Ok(out)
}

fn verify_vote_bundle(vote_proof_bundle: &[u8], vote_keys_bundle: &[u8]) -> bool {
    let Ok(vote_keys) = VoteKeysBundle::parse(vote_keys_bundle) else {
        return false;
    };
    if vote_keys.candidate_count != NUM_CANDIDATES {
        return false;
    }

    let Ok(vote_proof) = VoteProofBundle::parse(vote_proof_bundle, NUM_CANDIDATES) else {
        return false;
    };
    if vote_proof.tally_public_key != vote_keys.tally_public_key {
        return false;
    }
    let Ok(proof) = Groth16Proof::<Bn254>::deserialize_compressed(&vote_proof.proof_bytes[..])
    else {
        return false;
    };
    let Ok(vk) = deserialize_vk(&vote_keys.vk_bytes) else {
        return false;
    };

    Groth16::<Bn254>::verify(&vk, &vote_proof.verifier_public_inputs(), &proof).unwrap_or(false)
}

fn generate_verifier_source(vote_keys_bundle: &[u8]) -> Result<Vec<u8>, JsValue> {
    let vote_keys = VoteKeysBundle::parse(vote_keys_bundle).map_err(js_error)?;
    let vk = deserialize_vk(&vote_keys.vk_bytes).map_err(js_error)?;
    Ok(export_vk_to_solidity(&vk).into_bytes())
}

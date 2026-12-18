use ark_bn254::{Bn254, Fr, G1Affine, G2Affine};
use ark_ff::{BigInteger, PrimeField};
use ark_groth16::{Proof as Groth16Proof, ProvingKey, VerifyingKey};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use std::fmt::Write;

use crate::hash::hash_field_pair;
use crate::primitives::{
    encode_canonical_fr, parse_canonical_fr, BjjPoint, BjjPublicKey, BjjSecretKey,
};
use crate::tally::ElGamalCiphertext;
use crate::{
    BJJ_PK_BYTES, CIRCUIT_MERKLE_DEPTH, ELGAMAL_CT_BYTES, FR_BYTES, NUM_CANDIDATES,
    PROOF_SCALARS_BYTES, U32_LEN_BYTES, VKB_MIN_LEN, VKB_PK_DATA, VKB_PK_LEN_OFF,
    VKB_TALLY_PK_X,
};

pub(crate) fn encode_len_prefix(len: usize, label: &str) -> Result<[u8; 4], String> {
    u32::try_from(len)
        .map(u32::to_le_bytes)
        .map_err(|_| format!("{label} is too large to encode as u32"))
}

fn encode_solidity_field<F: PrimeField>(value: &F) -> String {
    let mut bytes = value.into_bigint().to_bytes_le();
    while bytes.last() == Some(&0) {
        bytes.pop();
    }
    if bytes.is_empty() {
        return "0x0".to_string();
    }
    bytes.reverse();
    format!("0x{}", hex::encode(bytes))
}

pub(crate) fn encode_fixed_bytes(bytes: &[u8]) -> String {
    let mut encoded = bytes.to_vec();
    encoded.reverse();
    format!("0x{}", hex::encode(encoded))
}

fn decode_hex_prefixed(value: &str, label: &str) -> Result<Vec<u8>, String> {
    let trimmed = value.trim();
    if !trimmed.starts_with("0x") {
        return Err(format!("{label} must be a 0x-prefixed hex string"));
    }
    if (trimmed.len() - 2) % 2 != 0 {
        return Err(format!(
            "{label} must be a 0x-prefixed hex string with an even number of digits"
        ));
    }

    hex::decode(&trimmed[2..]).map_err(|_| format!("{label} must be valid hexadecimal"))
}

pub(crate) fn parse_canonical_fr_hex(value: &str, label: &str) -> Result<[u8; FR_BYTES], String> {
    let mut decoded = decode_hex_prefixed(value, label)?;
    if decoded.len() != FR_BYTES {
        return Err(format!("{label} must be a 32-byte canonical hex value"));
    }

    decoded.reverse();
    let raw: [u8; FR_BYTES] = decoded
        .try_into()
        .map_err(|_| format!("{label} must be {FR_BYTES} bytes"))?;
    parse_canonical_fr(&raw, label)?;
    Ok(raw)
}

pub(crate) fn parse_distinct_sorted_field_hexes(
    values: &[String],
    label: &str,
) -> Result<Vec<Fr>, String> {
    if values.is_empty() {
        return Err(format!("{label} must contain at least one commitment"));
    }

    let mut raw_values = values
        .iter()
        .enumerate()
        .map(|(index, value)| parse_canonical_fr_hex(value, &format!("{label}[{index}]")))
        .collect::<Result<Vec<_>, _>>()?;

    raw_values.sort_by(|lhs, rhs| lhs.iter().rev().cmp(rhs.iter().rev()));

    for pair in raw_values.windows(2) {
        if pair[0] == pair[1] {
            return Err(format!("{label} contains duplicate commitments"));
        }
    }

    Ok(raw_values
        .into_iter()
        .map(|raw| {
            let value = Fr::from_le_bytes_mod_order(&raw);
            debug_assert_eq!(encode_canonical_fr(value), raw);
            value
        })
        .collect())
}

pub(crate) fn parse_merkle_siblings_flat(flat: &[u8], label: &str) -> Result<Vec<Fr>, String> {
    let expected = CIRCUIT_MERKLE_DEPTH * FR_BYTES;
    if flat.len() != expected {
        return Err(format!(
            "{label} must be {expected} bytes ({CIRCUIT_MERKLE_DEPTH} siblings * {FR_BYTES} bytes)"
        ));
    }

    flat.chunks_exact(FR_BYTES)
        .enumerate()
        .map(|(index, chunk)| parse_canonical_fr(chunk, &format!("{label}[{index}]")))
        .collect()
}

pub(crate) fn parse_merkle_dirs(raw: &[u8], label: &str) -> Result<Vec<bool>, String> {
    if raw.len() != CIRCUIT_MERKLE_DEPTH {
        return Err(format!(
            "{label} must be {CIRCUIT_MERKLE_DEPTH} bytes (one direction per tree level)"
        ));
    }

    raw.iter()
        .enumerate()
        .map(|(index, value)| match value {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(format!(
                "{label}[{index}] must be 0 (current node on the left) or 1 (current node on the right)"
            )),
        })
        .collect()
}

pub(crate) fn compute_root_from_path(leaf: Fr, siblings: &[Fr], dirs: &[bool]) -> Fr {
    let mut current = leaf;

    for (&sibling, &dir) in siblings.iter().zip(dirs.iter()) {
        let (left, right) = if dir {
            (sibling, current)
        } else {
            (current, sibling)
        };
        current = hash_field_pair(left, right);
    }

    current
}

pub(crate) struct MembershipWitnessInputs {
    pub(crate) voter_secret: BjjSecretKey,
    pub(crate) siblings: Vec<Fr>,
    pub(crate) dirs: Vec<bool>,
    pub(crate) merkle_root: Fr,
    pub(crate) nullifier: Fr,
    pub(crate) election_id: Fr,
}

impl MembershipWitnessInputs {
    pub(crate) fn from_path(
        sk_bytes: &[u8],
        siblings_flat: &[u8],
        path_indices: &[u8],
        merkle_root_bytes: &[u8],
        election_id_bytes: &[u8],
    ) -> Result<Self, String> {
        let voter_secret = BjjSecretKey::try_from_le_bytes(sk_bytes, "sk_bytes")?;
        let siblings = parse_merkle_siblings_flat(siblings_flat, "siblings_flat")?;
        let dirs = parse_merkle_dirs(path_indices, "path_indices")?;
        let merkle_root = parse_canonical_fr(merkle_root_bytes, "merkle_root")?;
        let election_id = parse_canonical_fr(election_id_bytes, "election_id")?;

        let computed_root =
            compute_root_from_path(voter_secret.election_commitment(election_id), &siblings, &dirs);
        if computed_root != merkle_root {
            return Err(
                "provided siblings/path_indices do not reconstruct the supplied merkle_root".into(),
            );
        }

        let nullifier = voter_secret.vote_nullifier(election_id);
        Ok(Self {
            voter_secret,
            siblings,
            dirs,
            merkle_root,
            nullifier,
            election_id,
        })
    }
}

fn read_u32_le(bytes: &[u8], label: &str) -> Result<u32, String> {
    let raw: [u8; U32_LEN_BYTES] = bytes
        .try_into()
        .map_err(|_| format!("{label} must be {U32_LEN_BYTES} bytes"))?;
    Ok(u32::from_le_bytes(raw))
}

pub(crate) fn parse_canonical_fr_bytes(
    bytes: &[u8],
    label: &str,
) -> Result<[u8; FR_BYTES], String> {
    let raw: [u8; FR_BYTES] = bytes
        .try_into()
        .map_err(|_| format!("{label} must be {FR_BYTES} bytes"))?;
    parse_canonical_fr(&raw, label)?;
    Ok(raw)
}

pub(crate) fn serialize_pk(pk: &ProvingKey<Bn254>) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    pk.serialize_compressed(&mut bytes)
        .map_err(|e| format!("PK serialisation failed: {e}"))?;
    Ok(bytes)
}

pub(crate) fn deserialize_pk(bytes: &[u8]) -> Result<ProvingKey<Bn254>, String> {
    ProvingKey::deserialize_compressed(bytes).map_err(|e| format!("Invalid proving key: {e}"))
}

pub(crate) fn serialize_vk(vk: &VerifyingKey<Bn254>) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    vk.serialize_compressed(&mut bytes)
        .map_err(|e| format!("VK serialisation failed: {e}"))?;
    Ok(bytes)
}

pub(crate) fn deserialize_vk(bytes: &[u8]) -> Result<VerifyingKey<Bn254>, String> {
    VerifyingKey::deserialize_compressed(bytes).map_err(|e| format!("Invalid verifying key: {e}"))
}

pub(crate) fn parse_tally_sums(flat: &[u8]) -> Result<Vec<(Fr, Fr, Fr, Fr)>, String> {
    let expected = NUM_CANDIDATES * ELGAMAL_CT_BYTES;
    if flat.len() != expected {
        return Err(format!(
            "sums_flat must be {expected} bytes ({NUM_CANDIDATES} candidates * 4 field elements)"
        ));
    }

    flat.chunks_exact(ELGAMAL_CT_BYTES)
        .enumerate()
        .map(|(index, chunk)| {
            let rx = parse_canonical_fr(&chunk[..FR_BYTES], &format!("sums_flat[{index}].R.x"))?;
            let ry = parse_canonical_fr(
                &chunk[FR_BYTES..2 * FR_BYTES],
                &format!("sums_flat[{index}].R.y"),
            )?;
            let cx = parse_canonical_fr(
                &chunk[2 * FR_BYTES..3 * FR_BYTES],
                &format!("sums_flat[{index}].C.x"),
            )?;
            let cy = parse_canonical_fr(
                &chunk[3 * FR_BYTES..ELGAMAL_CT_BYTES],
                &format!("sums_flat[{index}].C.y"),
            )?;

            BjjPoint::from_tuple((rx, ry)).validate(&format!("sums_flat[{index}].R"))?;
            BjjPoint::from_tuple((cx, cy)).validate(&format!("sums_flat[{index}].C"))?;

            Ok((rx, ry, cx, cy))
        })
        .collect()
}

pub(crate) struct VoteKeysBundle {
    pub(crate) candidate_count: usize,
    pub(crate) tally_public_key: BjjPublicKey,
    pub(crate) pk_bytes: Vec<u8>,
    pub(crate) vk_bytes: Vec<u8>,
}

impl VoteKeysBundle {
    pub(crate) fn parse(bundle: &[u8]) -> Result<Self, String> {
        if bundle.len() < VKB_MIN_LEN {
            return Err("vote keys bundle too short".into());
        }

        let candidate_count = bundle[0] as usize;
        if candidate_count != NUM_CANDIDATES {
            return Err(format!(
                "keys bundle has K={candidate_count} but this binary was compiled with NUM_CANDIDATES={NUM_CANDIDATES}"
            ));
        }

        let tally_public_key = BjjPublicKey::parse_bytes(
            &bundle[VKB_TALLY_PK_X..VKB_PK_LEN_OFF],
            "vote keys bundle tally_pk",
        )?;
        let pk_len = usize::try_from(read_u32_le(
            &bundle[VKB_PK_LEN_OFF..VKB_PK_DATA],
            "vote keys bundle pk_len",
        )?)
        .map_err(|_| "vote keys bundle pk_len does not fit in usize".to_string())?;
        if bundle.len() < VKB_PK_DATA + pk_len {
            return Err("vote keys bundle truncated".into());
        }

        Ok(Self {
            candidate_count,
            tally_public_key,
            pk_bytes: bundle[VKB_PK_DATA..VKB_PK_DATA + pk_len].to_vec(),
            vk_bytes: bundle[VKB_PK_DATA + pk_len..].to_vec(),
        })
    }
}

pub(crate) struct VoteProofBundle {
    pub(crate) proof_bytes: Vec<u8>,
    pub(crate) tally_public_key: BjjPublicKey,
    pub(crate) merkle_root: [u8; FR_BYTES],
    pub(crate) nullifier: [u8; FR_BYTES],
    pub(crate) election_id: [u8; FR_BYTES],
    pub(crate) ciphertexts: Vec<ElGamalCiphertext>,
}

impl VoteProofBundle {
    pub(crate) fn parse(bundle: &[u8], candidate_count: usize) -> Result<Self, String> {
        if bundle.len() < U32_LEN_BYTES {
            return Err("vote proof bundle too short".into());
        }

        let proof_len = usize::try_from(read_u32_le(
            &bundle[..U32_LEN_BYTES],
            "vote proof bundle proof_len",
        )?)
        .map_err(|_| "vote proof bundle proof_len does not fit in usize".to_string())?;
        let expected =
            U32_LEN_BYTES + proof_len + PROOF_SCALARS_BYTES + candidate_count * ELGAMAL_CT_BYTES;
        if bundle.len() != expected {
            return Err(format!(
                "vote proof bundle wrong length: expected {expected}, got {}",
                bundle.len()
            ));
        }

        let base = U32_LEN_BYTES + proof_len;
        let tally_public_key = BjjPublicKey::parse_bytes(
            &bundle[base..base + BJJ_PK_BYTES],
            "vote proof bundle tally_pk",
        )?;
        let merkle_root = parse_canonical_fr_bytes(
            &bundle[base + BJJ_PK_BYTES..base + BJJ_PK_BYTES + FR_BYTES],
            "vote proof bundle merkle_root",
        )?;
        let nullifier = parse_canonical_fr_bytes(
            &bundle[base + BJJ_PK_BYTES + FR_BYTES..base + BJJ_PK_BYTES + 2 * FR_BYTES],
            "vote proof bundle nullifier",
        )?;
        let election_id = parse_canonical_fr_bytes(
            &bundle[base + BJJ_PK_BYTES + 2 * FR_BYTES..base + PROOF_SCALARS_BYTES],
            "vote proof bundle election_id",
        )?;

        let mut ciphertexts = Vec::with_capacity(candidate_count);
        let mut offset = base + PROOF_SCALARS_BYTES;
        for index in 0..candidate_count {
            let rx = parse_canonical_fr(
                &bundle[offset..offset + FR_BYTES],
                &format!("vote proof bundle ciphertexts[{index}].R.x"),
            )?;
            let ry = parse_canonical_fr(
                &bundle[offset + FR_BYTES..offset + 2 * FR_BYTES],
                &format!("vote proof bundle ciphertexts[{index}].R.y"),
            )?;
            let cx = parse_canonical_fr(
                &bundle[offset + 2 * FR_BYTES..offset + 3 * FR_BYTES],
                &format!("vote proof bundle ciphertexts[{index}].C.x"),
            )?;
            let cy = parse_canonical_fr(
                &bundle[offset + 3 * FR_BYTES..offset + ELGAMAL_CT_BYTES],
                &format!("vote proof bundle ciphertexts[{index}].C.y"),
            )?;
            ciphertexts.push(ElGamalCiphertext::try_new(
                (rx, ry),
                (cx, cy),
                &format!("vote proof bundle ciphertexts[{index}]"),
            )?);
            offset += ELGAMAL_CT_BYTES;
        }

        Ok(Self {
            proof_bytes: bundle[U32_LEN_BYTES..base].to_vec(),
            tally_public_key,
            merkle_root,
            nullifier,
            election_id,
            ciphertexts,
        })
    }

    pub(crate) fn public_inputs_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(PROOF_SCALARS_BYTES + NUM_CANDIDATES * ELGAMAL_CT_BYTES);
        out.extend_from_slice(&self.tally_public_key.to_bytes());
        out.extend_from_slice(&self.merkle_root);
        out.extend_from_slice(&self.nullifier);
        out.extend_from_slice(&self.election_id);
        for ciphertext in &self.ciphertexts {
            ciphertext.append_bytes(&mut out);
        }
        out
    }

    pub(crate) fn encrypted_ballot_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(NUM_CANDIDATES * ELGAMAL_CT_BYTES);
        for ciphertext in &self.ciphertexts {
            ciphertext.append_bytes(&mut out);
        }
        out
    }

    pub(crate) fn verifier_public_inputs(&self) -> Vec<Fr> {
        let tally_pk = self.tally_public_key.to_tuple();
        let mut public_inputs = vec![
            tally_pk.0,
            tally_pk.1,
            Fr::from_le_bytes_mod_order(&self.merkle_root),
            Fr::from_le_bytes_mod_order(&self.nullifier),
            Fr::from_le_bytes_mod_order(&self.election_id),
        ];
        for ciphertext in &self.ciphertexts {
            ciphertext.append_public_inputs(&mut public_inputs);
        }
        public_inputs
    }

    pub(crate) fn export_contract_call(&self) -> Result<String, String> {
        let proof = Groth16Proof::<Bn254>::deserialize_compressed(&self.proof_bytes[..])
            .map_err(|e| format!("Invalid vote proof bytes: {e}"))?;

        let mut public_inputs = vec![
            encode_solidity_field(&self.tally_public_key.to_tuple().0),
            encode_solidity_field(&self.tally_public_key.to_tuple().1),
            encode_solidity_field(&Fr::from_le_bytes_mod_order(&self.merkle_root)),
            encode_solidity_field(&Fr::from_le_bytes_mod_order(&self.nullifier)),
            encode_solidity_field(&Fr::from_le_bytes_mod_order(&self.election_id)),
        ];
        for ciphertext in &self.ciphertexts {
            let (rx, ry) = ciphertext.randomization_point();
            let (cx, cy) = ciphertext.masked_point();
            public_inputs.extend([
                encode_solidity_field(&rx),
                encode_solidity_field(&ry),
                encode_solidity_field(&cx),
                encode_solidity_field(&cy),
            ]);
        }

        let public_inputs_json = public_inputs
            .iter()
            .map(|value| format!("\"{value}\""))
            .collect::<Vec<_>>()
            .join(",");

        let ax = encode_solidity_field(&proof.a.x);
        let ay = encode_solidity_field(&proof.a.y);
        let bx1 = encode_solidity_field(&proof.b.x.c1);
        let bx0 = encode_solidity_field(&proof.b.x.c0);
        let by1 = encode_solidity_field(&proof.b.y.c1);
        let by0 = encode_solidity_field(&proof.b.y.c0);
        let cx = encode_solidity_field(&proof.c.x);
        let cy = encode_solidity_field(&proof.c.y);

        Ok(format!(
            "{{\"publicInputs\":[{public_inputs_json}],\"proof\":{{\"A\":[\"{ax}\",\"{ay}\"],\"B\":[[\"{bx1}\",\"{bx0}\"],[\"{by1}\",\"{by0}\"]],\"C\":[\"{cx}\",\"{cy}\"]}}}}"
        ))
    }
}

pub fn export_vk_to_solidity(vk: &VerifyingKey<Bn254>) -> String {
    let encode_fq = |field: &ark_bn254::Fq| -> String {
        let mut bytes = field.into_bigint().to_bytes_le();
        bytes.reverse();
        format!("0x{}", hex::encode(bytes))
    };

    let g1 = |point: &G1Affine| -> (String, String) { (encode_fq(&point.x), encode_fq(&point.y)) };
    let g2 = |point: &G2Affine| -> (String, String, String, String) {
        (
            encode_fq(&point.x.c1),
            encode_fq(&point.x.c0),
            encode_fq(&point.y.c1),
            encode_fq(&point.y.c0),
        )
    };

    let (ax, ay) = g1(&vk.alpha_g1);
    let (bx1, bx0, by1, by0) = g2(&vk.beta_g2);
    let (gx1, gx0, gy1, gy0) = g2(&vk.gamma_g2);
    let (dx1, dx0, dy1, dy0) = g2(&vk.delta_g2);
    let n_pub = vk.gamma_abc_g1.len() - 1;

    let mut ic_lines = String::new();
    for (index, point) in vk.gamma_abc_g1.iter().enumerate() {
        let (px, py) = g1(point);
        let _ = writeln!(
            ic_lines,
            "        vk.IC[{index}] = Pairing.G1Point({px}, {py});"
        );
    }

    include_str!("Groth16VerifierTemplate.sol")
        .replace("__AX__", &ax)
        .replace("__AY__", &ay)
        .replace("__BX1__", &bx1)
        .replace("__BX0__", &bx0)
        .replace("__BY1__", &by1)
        .replace("__BY0__", &by0)
        .replace("__GX1__", &gx1)
        .replace("__GX0__", &gx0)
        .replace("__GY1__", &gy1)
        .replace("__GY0__", &gy0)
        .replace("__DX1__", &dx1)
        .replace("__DX0__", &dx0)
        .replace("__DY1__", &dy1)
        .replace("__DY0__", &dy0)
        .replace("__IC_LEN__", &vk.gamma_abc_g1.len().to_string())
        .replace("__IC_POINTS__\n", &ic_lines)
        .replace("__N_PUB__", &n_pub.to_string())
}

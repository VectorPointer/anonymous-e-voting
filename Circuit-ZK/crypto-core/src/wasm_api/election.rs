use serde::Serialize;
use wasm_bindgen::prelude::*;
use js_sys::{Array, Object};

use crate::codec::{
    compute_root_from_path, encode_fixed_bytes, parse_canonical_fr_bytes, parse_canonical_fr_hex,
    parse_distinct_sorted_field_hexes, parse_merkle_dirs, parse_merkle_siblings_flat,
    VoteKeysBundle,
};
use crate::merkle::Merkle;
use crate::primitives::encode_canonical_fr;
use crate::{CIRCUIT_MERKLE_DEPTH, FR_BYTES, VOTES_PER_VOTER};

use super::{
    js_error, js_get_array, js_get_string, js_get_u32, js_set, parse_canonical_fr_js,
    Commitment, MerkleRoot, VoteId,
};

#[derive(Clone, Serialize)]
struct MerklePathSiblingJson {
    hash: String,
    position: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MerklePathJson {
    commitment: String,
    merkle_root: String,
    siblings: Vec<MerklePathSiblingJson>,
    depth: u32,
}

#[wasm_bindgen]
#[derive(Clone)]
pub struct MerklePath {
    pub(super) commitment: [u8; FR_BYTES],
    pub(super) merkle_root: [u8; FR_BYTES],
    pub(super) siblings_flat: Vec<u8>,
    pub(super) path_indices: Vec<u8>,
}

impl MerklePath {
    pub(super) fn from_merkle(merkle: &Merkle, leaf_index: u32) -> Result<Self, JsValue> {
        let leaf_index_usize = leaf_index as usize;
        let commitment = *merkle
            .leaf(leaf_index_usize)
            .ok_or_else(|| js_error("leaf_index out of range"))?;
        let (siblings, dirs) = merkle.membership_path(leaf_index_usize).map_err(js_error)?;
        let mut siblings_flat = Vec::with_capacity(CIRCUIT_MERKLE_DEPTH * FR_BYTES);
        for sibling in siblings {
            siblings_flat.extend_from_slice(&encode_canonical_fr(sibling));
        }

        Ok(Self {
            commitment: encode_canonical_fr(commitment),
            merkle_root: encode_canonical_fr(merkle.root_fr()),
            siblings_flat,
            path_indices: dirs,
        })
    }

    fn json_value(&self) -> MerklePathJson {
        let siblings = self
            .siblings_flat
            .chunks_exact(FR_BYTES)
            .zip(self.path_indices.iter())
            .map(|(chunk, dir)| MerklePathSiblingJson {
                hash: encode_fixed_bytes(chunk),
                position: if *dir == 0 { "right" } else { "left" },
            })
            .collect();

        MerklePathJson {
            commitment: encode_fixed_bytes(&self.commitment),
            merkle_root: encode_fixed_bytes(&self.merkle_root),
            siblings,
            depth: self.path_indices.len() as u32,
        }
    }
}

#[wasm_bindgen]
impl MerklePath {
    #[wasm_bindgen(constructor)]
    pub fn new(
        commitment_bytes: &[u8],
        merkle_root_bytes: &[u8],
        siblings_flat: &[u8],
        path_indices: &[u8],
    ) -> Result<Self, JsValue> {
        let commitment = parse_canonical_fr_js(commitment_bytes, "commitment_bytes")?;
        let merkle_root = parse_canonical_fr_js(merkle_root_bytes, "merkle_root_bytes")?;
        let siblings =
            parse_merkle_siblings_flat(siblings_flat, "siblings_flat").map_err(js_error)?;
        let dirs = parse_merkle_dirs(path_indices, "path_indices").map_err(js_error)?;
        let computed_root = compute_root_from_path(commitment, &siblings, &dirs);
        if computed_root != merkle_root {
            return Err(js_error(
                "merkle path does not reconstruct the supplied merkle_root",
            ));
        }

        Ok(Self {
            commitment: encode_canonical_fr(commitment),
            merkle_root: encode_canonical_fr(merkle_root),
            siblings_flat: siblings_flat.to_vec(),
            path_indices: path_indices.to_vec(),
        })
    }

    #[wasm_bindgen(js_name = fromBundle)]
    pub fn from_bundle(
        commitment_bytes: &[u8],
        merkle_root_bytes: &[u8],
        siblings_flat: &[u8],
        path_indices: &[u8],
    ) -> Result<Self, JsValue> {
        Self::new(
            commitment_bytes,
            merkle_root_bytes,
            siblings_flat,
            path_indices,
        )
    }

    #[wasm_bindgen(js_name = fromRecord)]
    pub fn from_record(record: &JsValue) -> Result<Self, JsValue> {
        let label = "Merkle path record";
        let commitment_bytes =
            parse_canonical_fr_hex(&js_get_string(record, "commitment", label)?, "Merkle path record.commitment")
                .map_err(js_error)?;
        let merkle_root_bytes =
            parse_canonical_fr_hex(&js_get_string(record, "merkleRoot", label)?, "Merkle path record.merkleRoot")
                .map_err(js_error)?;
        let siblings = js_get_array(record, "siblings", label)?;
        let depth = js_get_u32(record, "depth", label)?;
        if depth as u32 != siblings.length() {
            return Err(js_error(
                "Merkle path record.depth does not match siblings.length",
            ));
        }

        let mut siblings_flat = Vec::with_capacity(siblings.length() as usize * FR_BYTES);
        let mut path_indices = Vec::with_capacity(siblings.length() as usize);
        for index in 0..siblings.length() {
            let sibling = siblings.get(index);
            let sibling_label = format!("Merkle path record.siblings[{index}]");
            let hash = js_get_string(&sibling, "hash", &sibling_label)?;
            siblings_flat.extend_from_slice(
                &parse_canonical_fr_hex(&hash, &format!("{sibling_label}.hash")).map_err(js_error)?,
            );

            let position = js_get_string(&sibling, "position", &sibling_label)?;
            let path_index = match position.as_str() {
                "left" => 1,
                "right" => 0,
                _ => {
                    return Err(js_error(format!(
                        "{sibling_label}.position must be 'left' or 'right'"
                    )))
                }
            };
            path_indices.push(path_index);
        }

        Self::new(
            &commitment_bytes,
            &merkle_root_bytes,
            &siblings_flat,
            &path_indices,
        )
    }

    pub fn commitment(&self) -> Vec<u8> {
        self.commitment.to_vec()
    }

    #[wasm_bindgen(js_name = merkleRoot)]
    pub fn merkle_root(&self) -> Vec<u8> {
        self.merkle_root.to_vec()
    }

    #[wasm_bindgen(js_name = siblingsFlat)]
    pub fn siblings_flat(&self) -> Vec<u8> {
        self.siblings_flat.clone()
    }

    #[wasm_bindgen(js_name = pathIndices)]
    pub fn path_indices(&self) -> Vec<u8> {
        self.path_indices.clone()
    }

    #[wasm_bindgen(js_name = commitmentValue)]
    pub fn commitment_value(&self) -> Commitment {
        Commitment::from_bytes(self.commitment)
    }

    #[wasm_bindgen(js_name = merkleRootValue)]
    pub fn merkle_root_value(&self) -> MerkleRoot {
        MerkleRoot::from_bytes(self.merkle_root)
    }

    pub fn depth(&self) -> u32 {
        self.path_indices.len() as u32
    }

    #[wasm_bindgen(js_name = toJson)]
    pub fn to_json(&self) -> Result<String, JsValue> {
        serde_json::to_string(&self.json_value())
            .map_err(|e| js_error(format!("failed to serialise merkle path: {e}")))
    }

    #[wasm_bindgen(js_name = toRecord)]
    pub fn to_record(&self, portal_election_id: &str) -> Result<JsValue, JsValue> {
        let record = Object::new();
        js_set(&record, "portalElectionId", JsValue::from_str(portal_election_id))?;
        js_set(
            &record,
            "commitment",
            JsValue::from_str(&encode_fixed_bytes(&self.commitment)),
        )?;
        js_set(
            &record,
            "merkleRoot",
            JsValue::from_str(&encode_fixed_bytes(&self.merkle_root)),
        )?;

        let siblings = Array::new();
        for (chunk, dir) in self.siblings_flat.chunks_exact(FR_BYTES).zip(self.path_indices.iter()) {
            let sibling = Object::new();
            js_set(
                &sibling,
                "hash",
                JsValue::from_str(&encode_fixed_bytes(chunk)),
            )?;
            js_set(
                &sibling,
                "position",
                JsValue::from_str(if *dir == 0 { "right" } else { "left" }),
            )?;
            siblings.push(&sibling);
        }
        js_set(&record, "siblings", JsValue::from(siblings))?;
        js_set(
            &record,
            "depth",
            JsValue::from_f64(self.path_indices.len() as f64),
        )?;
        Ok(JsValue::from(record))
    }
}

#[wasm_bindgen]
pub struct Census {
    merkle: Merkle,
}

#[wasm_bindgen]
impl Census {
    #[wasm_bindgen(constructor)]
    pub fn new(commitments_flat: &[u8]) -> Result<Self, JsValue> {
        Ok(Self {
            merkle: Merkle::new(commitments_flat)?,
        })
    }

    #[wasm_bindgen(js_name = create)]
    pub fn create(commitments_flat: &[u8]) -> Result<Self, JsValue> {
        Self::new(commitments_flat)
    }

    #[wasm_bindgen(js_name = fromSnapshot)]
    pub fn from_snapshot(snapshot: &JsValue) -> Result<Self, JsValue> {
        let commitments = js_get_array(snapshot, "commitments", "Frozen census snapshot")?;
        let mut hex_values = Vec::with_capacity(commitments.length() as usize);
        for index in 0..commitments.length() {
            let value = commitments.get(index).as_string().ok_or_else(|| {
                js_error(format!(
                    "Frozen census snapshot.commitments[{index}] must be a string"
                ))
            })?;
            hex_values.push(value);
        }

        let leaves =
            parse_distinct_sorted_field_hexes(&hex_values, "Frozen census snapshot.commitments")
                .map_err(js_error)?;
        Ok(Self {
            merkle: Merkle::try_from_leaves(leaves).map_err(js_error)?,
        })
    }

    pub fn root(&self) -> Vec<u8> {
        self.merkle.root()
    }

    #[wasm_bindgen(js_name = rootValue)]
    pub fn root_value(&self) -> MerkleRoot {
        MerkleRoot::from_bytes(encode_canonical_fr(self.merkle.root_fr()))
    }

    #[wasm_bindgen(js_name = leafCount)]
    pub fn leaf_count(&self) -> u32 {
        self.merkle.leaf_count()
    }

    #[wasm_bindgen(js_name = getPath)]
    pub fn get_path(&self, leaf_index: u32) -> Result<MerklePath, JsValue> {
        MerklePath::from_merkle(&self.merkle, leaf_index)
    }

    #[wasm_bindgen(js_name = pathForCommitment)]
    pub fn path_for_commitment(&self, commitment: &Commitment) -> Result<MerklePath, JsValue> {
        let target = parse_canonical_fr_js(commitment.as_bytes(), "commitment")?;
        let leaf_count = self.merkle.leaf_count() as usize;
        let leaf_index = (0..leaf_count)
            .find(|index| self.merkle.leaf(*index).is_some_and(|leaf| *leaf == target))
            .ok_or_else(|| js_error("commitment not found in frozen census"))?;
        MerklePath::from_merkle(&self.merkle, leaf_index as u32)
    }
}

#[wasm_bindgen]
#[derive(Clone)]
pub struct ElectionPackage {
    pub(super) election_id: [u8; FR_BYTES],
    pub(super) merkle_path: MerklePath,
    pub(super) vote_keys_bundle: Vec<u8>,
}

#[wasm_bindgen]
impl ElectionPackage {
    #[wasm_bindgen(constructor)]
    pub fn new(
        election_id_bytes: &[u8],
        merkle_path: &MerklePath,
        vote_keys_bundle: &[u8],
    ) -> Result<Self, JsValue> {
        let election_id = parse_canonical_fr_bytes(election_id_bytes, "election_id").map_err(js_error)?;
        VoteKeysBundle::parse(vote_keys_bundle).map_err(js_error)?;

        Ok(Self {
            election_id,
            merkle_path: merkle_path.clone(),
            vote_keys_bundle: vote_keys_bundle.to_vec(),
        })
    }

    #[wasm_bindgen(js_name = create)]
    pub fn create(
        election_id_bytes: &[u8],
        merkle_path: &MerklePath,
        vote_keys_bundle: &[u8],
    ) -> Result<Self, JsValue> {
        Self::new(election_id_bytes, merkle_path, vote_keys_bundle)
    }

    #[wasm_bindgen(js_name = createFromValues)]
    pub fn create_from_values(
        election_id: &VoteId,
        merkle_path: &MerklePath,
        vote_keys_bundle: &[u8],
    ) -> Result<Self, JsValue> {
        Self::new(election_id.as_bytes(), merkle_path, vote_keys_bundle)
    }

    #[wasm_bindgen(js_name = protocolElectionId)]
    pub fn protocol_election_id(&self) -> Vec<u8> {
        self.election_id.to_vec()
    }

    #[wasm_bindgen(js_name = merklePath)]
    pub fn merkle_path(&self) -> MerklePath {
        self.merkle_path.clone()
    }

    #[wasm_bindgen(js_name = merkleRoot)]
    pub fn merkle_root(&self) -> Vec<u8> {
        self.merkle_path.merkle_root()
    }

    #[wasm_bindgen(js_name = voteKeysBundle)]
    pub fn vote_keys_bundle(&self) -> Vec<u8> {
        self.vote_keys_bundle.clone()
    }

    #[wasm_bindgen(js_name = candidateCount)]
    pub fn candidate_count(&self) -> Result<u32, JsValue> {
        let keys = VoteKeysBundle::parse(&self.vote_keys_bundle).map_err(js_error)?;
        Ok(keys.candidate_count as u32)
    }

    #[wasm_bindgen(js_name = votesPerVoter)]
    pub fn votes_per_voter(&self) -> u32 {
        VOTES_PER_VOTER as u32
    }
}

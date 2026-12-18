mod field_types;
mod dkg;
mod election;
mod identity;
mod threshold;
mod voting;

use ark_bn254::Fr;
use js_sys::{Array, Object, Reflect};
use wasm_bindgen::prelude::*;

use crate::primitives::parse_canonical_fr;

fn js_error(message: impl Into<String>) -> JsValue {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = message.into();
        JsValue::NULL
    }

    #[cfg(target_arch = "wasm32")]
    JsValue::from_str(&message.into())
}

fn parse_canonical_fr_js(bytes: &[u8], label: &str) -> Result<Fr, JsValue> {
    parse_canonical_fr(bytes, label).map_err(js_error)
}

fn js_get_required(value: &JsValue, key: &str, label: &str) -> Result<JsValue, JsValue> {
    let result = Reflect::get(value, &JsValue::from_str(key))
        .map_err(|_| js_error(format!("failed to read {label}.{key}")))?;
    if result.is_undefined() || result.is_null() {
        return Err(js_error(format!("{label}.{key} is required")));
    }
    Ok(result)
}

fn js_get_string(value: &JsValue, key: &str, label: &str) -> Result<String, JsValue> {
    js_get_required(value, key, label)?
        .as_string()
        .ok_or_else(|| js_error(format!("{label}.{key} must be a string")))
}

fn js_get_u32(value: &JsValue, key: &str, label: &str) -> Result<u32, JsValue> {
    let number = js_get_required(value, key, label)?
        .as_f64()
        .ok_or_else(|| js_error(format!("{label}.{key} must be a number")))?;
    if number < 0.0 || number.fract() != 0.0 || number > u32::MAX as f64 {
        return Err(js_error(format!(
            "{label}.{key} must be a non-negative integer"
        )));
    }
    Ok(number as u32)
}

fn js_get_array(value: &JsValue, key: &str, label: &str) -> Result<Array, JsValue> {
    let array_value = js_get_required(value, key, label)?;
    if !Array::is_array(&array_value) {
        return Err(js_error(format!("{label}.{key} must be an array")));
    }
    Ok(Array::from(&array_value))
}

fn js_set(object: &Object, key: &str, value: JsValue) -> Result<(), JsValue> {
    let success = Reflect::set(object.as_ref(), &JsValue::from_str(key), &value)
        .map_err(|_| js_error(format!("failed to assign object property {key}")))?;
    if !success {
        return Err(js_error(format!("failed to assign object property {key}")));
    }
    Ok(())
}

pub use crate::codec::export_vk_to_solidity;
pub use dkg::DkgCeremony;
pub use field_types::{Commitment, IdentitySecret, MerkleRoot, Nullifier, VoteId};
pub use election::{Census, ElectionPackage, MerklePath};
pub use identity::Identity;
pub use voting::{Contract, MembershipSetup, Tally, Vote, VotePacket, VoteSetup};

use wasm_bindgen::prelude::*;

use crate::FR_BYTES;

macro_rules! define_field_wrapper {
    ($name:ident) => {
        #[wasm_bindgen]
        #[derive(Clone)]
        pub struct $name {
            bytes: [u8; FR_BYTES],
        }

        impl $name {
            #[allow(dead_code)]
            pub(crate) fn from_bytes(bytes: [u8; FR_BYTES]) -> Self {
                Self { bytes }
            }

            #[allow(dead_code)]
            pub(crate) fn as_bytes(&self) -> &[u8; FR_BYTES] {
                &self.bytes
            }
        }

        #[wasm_bindgen]
        impl $name {
            pub fn equals(&self, other: &$name) -> bool {
                self.bytes == other.bytes
            }
        }
    };
}

define_field_wrapper!(IdentitySecret);
define_field_wrapper!(VoteId);
define_field_wrapper!(Commitment);
define_field_wrapper!(MerkleRoot);
define_field_wrapper!(Nullifier);

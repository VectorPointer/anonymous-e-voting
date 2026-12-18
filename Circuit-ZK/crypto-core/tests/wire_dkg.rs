#![allow(clippy::expect_used, clippy::unwrap_used)]

use crypto_core::wire::dkg::{
    CeremonyCompletePayload, DkgEnvelope, DkgEnvelopeKind, DkgPayload, EncryptedSharePayload,
    SessionAbortPayload, ShareAckPayload, ED25519_SIGNATURE_BYTES,
};
use crypto_core::{BJJ_PK_BYTES, FR_BYTES};

#[test]
fn dkg_envelope_roundtrip_borsh() {
    let envelope = DkgEnvelope::new(
        "session-1",
        2,
        "msg-1",
        "trustee-a",
        Some("trustee-b".to_string()),
        DkgEnvelopeKind::EncryptedShare,
        DkgPayload::EncryptedShare(EncryptedSharePayload {
            trustee_id: "trustee-a".to_string(),
            trustee_index: 1,
            recipient_trustee_id: "trustee-b".to_string(),
            recipient_trustee_index: 2,
            encrypted_share: [7u8; 80],
        }),
        Some([9u8; ED25519_SIGNATURE_BYTES]),
        1_714_000_000_000,
    );

    let encoded = envelope.encode_borsh().expect("encode");
    let decoded = DkgEnvelope::decode_borsh(&encoded).expect("decode");
    assert_eq!(decoded, envelope);
}

#[test]
fn dkg_envelope_rejects_kind_payload_mismatch() {
    let envelope = DkgEnvelope::new(
        "session-1",
        0,
        "msg-1",
        "trustee-a",
        None,
        DkgEnvelopeKind::ShareAck,
        DkgPayload::SessionAbort(SessionAbortPayload {
            reason: "boom".to_string(),
        }),
        None,
        0,
    );

    let error = envelope.encode_borsh().expect_err("expected mismatch");
    assert!(error.contains("kind does not match payload"));
}

#[test]
fn dkg_payload_validation_rejects_incomplete_messages() {
    let invalid_ack = DkgPayload::ShareAck(ShareAckPayload {
        message_id: String::new(),
        accepted: false,
        reason: None,
    });
    assert!(invalid_ack.validate().is_err());

    let complete = DkgPayload::CeremonyComplete(CeremonyCompletePayload {
        tally_public_key: [3u8; BJJ_PK_BYTES],
        transcript_hash: Some([4u8; FR_BYTES]),
    });
    assert!(complete.validate().is_ok());
}

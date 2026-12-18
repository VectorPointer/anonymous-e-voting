use borsh::{BorshDeserialize, BorshSerialize};

use crate::dkg::ENCRYPTED_SHARE_BYTES;
use crate::{BJJ_PK_BYTES, FR_BYTES};

pub const DKG_WIRE_VERSION: u16 = 1;
pub const ED25519_SIGNATURE_BYTES: usize = 64;

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub enum DkgEnvelopeKind {
    JoinSession,
    SessionStart,
    SessionAbort,
    VssCommitment,
    EncryptedShare,
    ShareAck,
    CeremonyComplete,
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct JoinSessionPayload {
    pub trustee_id: String,
    pub trustee_index: u32,
    pub operational_public_key: [u8; BJJ_PK_BYTES],
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct SessionStartPayload {
    pub ceremony_id: String,
    pub election_id: String,
    pub threshold: u32,
    pub trustee_count: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct SessionAbortPayload {
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct VssCommitmentPayload {
    pub trustee_id: String,
    pub trustee_index: u32,
    pub commitments: Vec<[u8; BJJ_PK_BYTES]>,
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct EncryptedSharePayload {
    pub trustee_id: String,
    pub trustee_index: u32,
    pub recipient_trustee_id: String,
    pub recipient_trustee_index: u32,
    pub encrypted_share: [u8; ENCRYPTED_SHARE_BYTES],
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct ShareAckPayload {
    pub message_id: String,
    pub accepted: bool,
    pub reason: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct CeremonyCompletePayload {
    pub tally_public_key: [u8; BJJ_PK_BYTES],
    pub transcript_hash: Option<[u8; FR_BYTES]>,
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub enum DkgPayload {
    JoinSession(JoinSessionPayload),
    SessionStart(SessionStartPayload),
    SessionAbort(SessionAbortPayload),
    VssCommitment(VssCommitmentPayload),
    EncryptedShare(EncryptedSharePayload),
    ShareAck(ShareAckPayload),
    CeremonyComplete(CeremonyCompletePayload),
}

#[derive(Clone, Debug, PartialEq, Eq, BorshSerialize, BorshDeserialize)]
pub struct DkgEnvelope {
    pub wire_version: u16,
    pub session_id: String,
    pub round: u32,
    pub message_id: String,
    pub sender_id: String,
    pub recipient_id: Option<String>,
    pub kind: DkgEnvelopeKind,
    pub payload: DkgPayload,
    pub signature: Option<[u8; ED25519_SIGNATURE_BYTES]>,
    pub timestamp_ms: u64,
}

impl DkgEnvelope {
    pub fn new(
        session_id: impl Into<String>,
        round: u32,
        message_id: impl Into<String>,
        sender_id: impl Into<String>,
        recipient_id: Option<String>,
        kind: DkgEnvelopeKind,
        payload: DkgPayload,
        signature: Option<[u8; ED25519_SIGNATURE_BYTES]>,
        timestamp_ms: u64,
    ) -> Self {
        Self {
            wire_version: DKG_WIRE_VERSION,
            session_id: session_id.into(),
            round,
            message_id: message_id.into(),
            sender_id: sender_id.into(),
            recipient_id,
            kind,
            payload,
            signature,
            timestamp_ms,
        }
    }

    pub fn encode_borsh(&self) -> Result<Vec<u8>, String> {
        self.validate()?;
        borsh::to_vec(self).map_err(|e| format!("failed to serialise DKG envelope: {e}"))
    }

    pub fn decode_borsh(bytes: &[u8]) -> Result<Self, String> {
        let message = Self::try_from_slice(bytes)
            .map_err(|e| format!("failed to decode DKG envelope: {e}"))?;
        message.validate()?;
        Ok(message)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.wire_version != DKG_WIRE_VERSION {
            return Err(format!(
                "unsupported DKG wire version: {}",
                self.wire_version
            ));
        }
        if self.session_id.trim().is_empty() {
            return Err("session_id is required".into());
        }
        if self.message_id.trim().is_empty() {
            return Err("message_id is required".into());
        }
        if self.sender_id.trim().is_empty() {
            return Err("sender_id is required".into());
        }

        self.payload.validate()?;
        if !self.kind.matches_payload(&self.payload) {
            return Err("envelope kind does not match payload variant".into());
        }

        Ok(())
    }
}

impl DkgEnvelopeKind {
    pub fn matches_payload(&self, payload: &DkgPayload) -> bool {
        matches!(
            (self, payload),
            (Self::JoinSession, DkgPayload::JoinSession(_))
                | (Self::SessionStart, DkgPayload::SessionStart(_))
                | (Self::SessionAbort, DkgPayload::SessionAbort(_))
                | (Self::VssCommitment, DkgPayload::VssCommitment(_))
                | (Self::EncryptedShare, DkgPayload::EncryptedShare(_))
                | (Self::ShareAck, DkgPayload::ShareAck(_))
                | (Self::CeremonyComplete, DkgPayload::CeremonyComplete(_))
        )
    }
}

impl DkgPayload {
    pub fn validate(&self) -> Result<(), String> {
        match self {
            Self::JoinSession(payload) => payload.validate(),
            Self::SessionStart(payload) => payload.validate(),
            Self::SessionAbort(payload) => payload.validate(),
            Self::VssCommitment(payload) => payload.validate(),
            Self::EncryptedShare(payload) => payload.validate(),
            Self::ShareAck(payload) => payload.validate(),
            Self::CeremonyComplete(payload) => payload.validate(),
        }
    }
}

impl JoinSessionPayload {
    pub fn validate(&self) -> Result<(), String> {
        if self.trustee_id.trim().is_empty() {
            return Err("join_session.trustee_id is required".into());
        }
        if self.trustee_index == 0 {
            return Err("join_session.trustee_index must be >= 1".into());
        }
        Ok(())
    }
}

impl SessionStartPayload {
    pub fn validate(&self) -> Result<(), String> {
        if self.ceremony_id.trim().is_empty() {
            return Err("session_start.ceremony_id is required".into());
        }
        if self.election_id.trim().is_empty() {
            return Err("session_start.election_id is required".into());
        }
        if self.threshold == 0 {
            return Err("session_start.threshold must be >= 1".into());
        }
        if self.trustee_count < self.threshold {
            return Err("session_start.trustee_count must be >= threshold".into());
        }
        Ok(())
    }
}

impl SessionAbortPayload {
    pub fn validate(&self) -> Result<(), String> {
        if self.reason.trim().is_empty() {
            return Err("session_abort.reason is required".into());
        }
        Ok(())
    }
}

impl VssCommitmentPayload {
    pub fn validate(&self) -> Result<(), String> {
        if self.trustee_id.trim().is_empty() {
            return Err("vss_commitment.trustee_id is required".into());
        }
        if self.trustee_index == 0 {
            return Err("vss_commitment.trustee_index must be >= 1".into());
        }
        if self.commitments.is_empty() {
            return Err("vss_commitment.commitments cannot be empty".into());
        }
        Ok(())
    }
}

impl EncryptedSharePayload {
    pub fn validate(&self) -> Result<(), String> {
        if self.trustee_id.trim().is_empty() {
            return Err("encrypted_share.trustee_id is required".into());
        }
        if self.recipient_trustee_id.trim().is_empty() {
            return Err("encrypted_share.recipient_trustee_id is required".into());
        }
        if self.trustee_index == 0 {
            return Err("encrypted_share.trustee_index must be >= 1".into());
        }
        if self.recipient_trustee_index == 0 {
            return Err("encrypted_share.recipient_trustee_index must be >= 1".into());
        }
        Ok(())
    }
}

impl ShareAckPayload {
    pub fn validate(&self) -> Result<(), String> {
        if self.message_id.trim().is_empty() {
            return Err("share_ack.message_id is required".into());
        }
        if !self.accepted && self.reason.as_deref().is_none_or(str::is_empty) {
            return Err("share_ack.reason is required when accepted=false".into());
        }
        Ok(())
    }
}

impl CeremonyCompletePayload {
    pub fn validate(&self) -> Result<(), String> {
        Ok(())
    }
}

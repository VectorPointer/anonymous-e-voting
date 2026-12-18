#![allow(clippy::expect_used, clippy::unwrap_used)]

mod common;

use std::collections::HashSet;

use common::{
    ballot_for_voter, decode_u64_le_vec, expected_counts, fixed_election_id, flatten,
    split_tally_keypair, sum_ciphertexts_from_public_inputs,
};
use crypto_core::{
    Census, ElectionPackage, Identity, Tally, Vote, VotePacket, VoteSetup, FR_BYTES, NUM_CANDIDATES,
};

struct VoteChain {
    merkle_root: Vec<u8>,
    spent_nullifiers: HashSet<Vec<u8>>,
    accepted_public_inputs: Vec<Vec<u8>>,
}

impl VoteChain {
    fn cast(
        &mut self,
        vote_packet: &VotePacket,
        election_package: &ElectionPackage,
    ) -> Result<(), String> {
        if !Vote::verify(vote_packet, election_package) {
            return Err("invalid vote proof".into());
        }

        let merkle_root = vote_packet
            .merkle_root()
            .map_err(|_| "invalid packet merkle root".to_string())?;
        if merkle_root != self.merkle_root {
            return Err("stale merkle root".into());
        }

        let nullifier = vote_packet
            .nullifier()
            .map_err(|_| "invalid packet nullifier".to_string())?;
        if !self.spent_nullifiers.insert(nullifier) {
            return Err("nullifier already spent".into());
        }

        self.accepted_public_inputs.push(
            vote_packet
                .public_inputs()
                .map_err(|_| "invalid public inputs".to_string())?,
        );
        Ok(())
    }
}

#[test]
fn vote_chain_rejects_duplicate_nullifier() {
    let identity = Identity::create();
    let election_id = fixed_election_id(9001);
    let commitments_flat = flatten(&[identity
        .commitment_for_election(&election_id)
        .expect("election commitment")]);
    let census = Census::create(&commitments_flat).expect("census");

    let tally = Tally::new();
    let tally_keypair = tally.generate_key_pair();
    let (_, pk_tally) = split_tally_keypair(&tally_keypair);
    let vote_keys_bundle = VoteSetup::create(&pk_tally).expect("vote setup");

    let path = census.get_path(0).expect("path");
    let election_package =
        ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package");
    let vote_packet =
        Vote::prove(&identity, &ballot_for_voter(0), &election_package).expect("vote packet");

    let mut chain = VoteChain {
        merkle_root: census.root(),
        spent_nullifiers: HashSet::new(),
        accepted_public_inputs: Vec::new(),
    };

    chain
        .cast(&vote_packet, &election_package)
        .expect("first cast");
    assert_eq!(
        chain
            .cast(&vote_packet, &election_package)
            .expect_err("duplicate vote"),
        "nullifier already spent",
    );
}

#[test]
fn vote_chain_tallies_accepted_ballots() {
    let identities: Vec<Identity> = (0..2).map(|_| Identity::create()).collect();
    let election_id = fixed_election_id(42);
    let commitments: Vec<Vec<u8>> = identities
        .iter()
        .map(|identity| {
            identity
                .commitment_for_election(&election_id)
                .expect("election commitment")
        })
        .collect();
    let commitments_flat = flatten(&commitments);
    let census = Census::create(&commitments_flat).expect("census");

    let tally = Tally::new();
    let tally_keypair = tally.generate_key_pair();
    let (sk_tally, pk_tally) = split_tally_keypair(&tally_keypair);
    let vote_keys_bundle = VoteSetup::create(&pk_tally).expect("vote setup");

    let ballots: Vec<Vec<u8>> = (0..identities.len()).map(ballot_for_voter).collect();
    let expected = expected_counts(&ballots);

    let mut chain = VoteChain {
        merkle_root: census.root(),
        spent_nullifiers: HashSet::new(),
        accepted_public_inputs: Vec::new(),
    };

    let mut first_packet = None;
    let mut first_package = None;

    for (index, identity) in identities.iter().enumerate() {
        let path = census.get_path(index as u32).expect("path");
        let election_package =
            ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package");
        let vote_packet =
            Vote::prove(identity, &ballots[index], &election_package).expect("vote packet");

        if index == 0 {
            first_packet =
                Some(VotePacket::from_bundle(&vote_packet.bundle()).expect("first packet"));
            first_package = Some(election_package.clone());
        }

        chain
            .cast(&vote_packet, &election_package)
            .expect("cast vote");
    }

    assert_eq!(
        chain
            .cast(
                &first_packet.expect("first packet"),
                &first_package.expect("first package"),
            )
            .expect_err("duplicate vote"),
        "nullifier already spent",
    );

    for public_inputs in &chain.accepted_public_inputs {
        assert_eq!(
            public_inputs.len(),
            common::PROOF_SCALARS_BYTES + NUM_CANDIDATES * common::ELGAMAL_CT_BYTES,
        );
        assert_eq!(public_inputs[2 * FR_BYTES..3 * FR_BYTES], chain.merkle_root[..]);
    }

    let sums_flat = sum_ciphertexts_from_public_inputs(&chain.accepted_public_inputs);
    let counts = decode_u64_le_vec(
        &tally
            .decrypt(&sums_flat, &sk_tally, identities.len() as u32)
            .expect("tally decrypt"),
    );

    assert_eq!(counts, expected);
}

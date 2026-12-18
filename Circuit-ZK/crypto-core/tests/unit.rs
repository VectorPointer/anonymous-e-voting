#![allow(clippy::expect_used, clippy::unwrap_used)]

mod common;

use ark_bn254::Fr;
use ark_ff::{PrimeField, Zero};

use common::{
    ballot_for_voter, decode_u64_le_vec, encode_canonical_fr, expected_counts, fixed_election_id, flatten,
    solidity_is_on_curve_coords, split_tally_keypair, sum_ciphertexts_from_public_inputs,
};
use crypto_core::{
    decrypt_tally, shamir_lagrange_coeffs, shamir_reconstruct, shamir_split, Census, Contract,
    ElectionPackage, Identity, MembershipSetup, Tally, Vote, VotePacket, VoteSetup,
    CIRCUIT_MERKLE_DEPTH, FR_BYTES, NUM_CANDIDATES,
};

#[test]
fn rust_helpers_reject_invalid_inputs() {
    let invalid_sums = vec![(
        Fr::from(1u64),
        Fr::from(1u64),
        Fr::from(1u64),
        Fr::from(1u64),
    )];

    assert!(shamir_split(Fr::from(7u64), 0, 2).is_err());
    assert!(shamir_reconstruct(&[]).is_err());
    assert!(shamir_lagrange_coeffs(&[]).is_err());
    assert!(decrypt_tally(&invalid_sums, Fr::zero(), 1).is_err());
}

#[test]
fn public_getters_return_copies_and_vote_flow_roundtrips() {
    let identity = Identity::create();
    let sealed_identity = identity
        .seal("correct horse battery staple")
        .expect("sealed identity");
    let restored_identity =
        Identity::from_encrypted(&sealed_identity, "correct horse battery staple")
            .expect("restored identity");
    assert!(Identity::from_encrypted(&sealed_identity, "wrong passphrase").is_err());
    assert_eq!(identity.public_key(), restored_identity.public_key());

    let mut public_key = identity.public_key();
    public_key[0] ^= 0xff;
    assert_ne!(public_key, identity.public_key());

    let election_id = fixed_election_id(501);
    let election_commitment = restored_identity
        .commitment_for_election(&election_id)
        .expect("election commitment");
    assert_eq!(election_commitment.len(), FR_BYTES);
    assert_ne!(
        election_commitment,
        restored_identity
            .commitment_for_election(&fixed_election_id(502))
            .expect("second election commitment")
    );
    let commitments_flat = flatten(&[election_commitment]);
    let census = Census::create(&commitments_flat).expect("census");
    assert_eq!(census.leaf_count(), 1);
    assert_eq!(census.root().len(), FR_BYTES);

    let path = census.get_path(0).expect("path");
    assert_eq!(path.depth(), CIRCUIT_MERKLE_DEPTH as u32);
    assert_eq!(path.merkle_root(), census.root());

    let mut siblings_flat = path.siblings_flat();
    siblings_flat[0] ^= 0xff;
    assert_ne!(siblings_flat, path.siblings_flat());

    let mut path_indices = path.path_indices();
    path_indices[0] ^= 0x01;
    assert_ne!(path_indices, path.path_indices());

    let tally = Tally::new();
    let tally_keypair = tally.generate_key_pair();
    let (_, tally_public_key) = split_tally_keypair(&tally_keypair);

    let membership_keys = MembershipSetup::create().expect("membership setup");
    assert!(!membership_keys.is_empty());

    let vote_keys_bundle = VoteSetup::create(&tally_public_key).expect("vote setup");
    assert_eq!(VoteSetup::votes_per_voter(), 1);

    let verifier_source = String::from_utf8(
        Contract::generate_verifier(&vote_keys_bundle).expect("generated verifier"),
    )
    .expect("verifier utf8");
    assert!(verifier_source.contains("contract Groth16Verifier"));

    let election_package =
        ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package");
    assert_eq!(election_package.protocol_election_id(), election_id);
    assert_eq!(election_package.merkle_root(), census.root());
    assert_eq!(
        election_package.candidate_count().expect("candidate count"),
        NUM_CANDIDATES as u32
    );

    let mut vote_keys_copy = election_package.vote_keys_bundle();
    vote_keys_copy[0] ^= 0xff;
    assert_ne!(vote_keys_copy, election_package.vote_keys_bundle());

    let package_path = election_package.merkle_path();
    let mut package_path_dirs = package_path.path_indices();
    package_path_dirs[0] ^= 0x01;
    assert_ne!(
        package_path_dirs,
        election_package.merkle_path().path_indices()
    );

    let ballot = ballot_for_voter(0);
    let vote_packet =
        Vote::prove(&restored_identity, &ballot, &election_package).expect("vote packet");
    assert!(Vote::verify(&vote_packet, &election_package));

    let wrong_election_package =
        ElectionPackage::create(&fixed_election_id(502), &path, &vote_keys_bundle)
            .expect("wrong election package");
    assert!(!Vote::verify(&vote_packet, &wrong_election_package));

    let mut bundle = vote_packet.bundle();
    bundle[0] ^= 0xff;
    assert_ne!(bundle, vote_packet.bundle());

    let reparsed = VotePacket::from_bundle(&vote_packet.bundle()).expect("reparse bundle");
    assert_eq!(reparsed.protocol_election_id().expect("vote id"), election_id);

    let mut encrypted_ballot = vote_packet.encrypted_ballot().expect("encrypted ballot");
    encrypted_ballot[0] ^= 0xff;
    assert_ne!(
        encrypted_ballot,
        vote_packet.encrypted_ballot().expect("encrypted ballot")
    );

    let mut public_inputs = vote_packet.public_inputs().expect("public inputs");
    public_inputs[0] ^= 0xff;
    assert_ne!(
        public_inputs,
        vote_packet.public_inputs().expect("public inputs")
    );

    assert_eq!(
        vote_packet.public_inputs().expect("public inputs").len(),
        common::PROOF_SCALARS_BYTES + NUM_CANDIDATES * common::ELGAMAL_CT_BYTES
    );
    assert_eq!(
        vote_packet.merkle_root().expect("packet root"),
        census.root()
    );
    assert_eq!(vote_packet.protocol_election_id().expect("packet vote id"), election_id);
    assert_eq!(vote_packet.nullifier().expect("nullifier").len(), FR_BYTES);
    assert!(vote_packet
        .export_contract_call()
        .expect("contract call")
        .contains("\"publicInputs\""));
}

#[test]
fn shamir_helpers_roundtrip_and_tally_api_agree() {
    let secret = Fr::from(123456u64);
    let shares = shamir_split(secret, 3, 5).expect("shamir split");
    let recovered = shamir_reconstruct(&shares[..3]).expect("shamir reconstruct");
    let lambdas = shamir_lagrange_coeffs(&[shares[0].0, shares[1].0, shares[2].0])
        .expect("lagrange coefficients");

    assert_eq!(recovered, secret);
    assert_eq!(lambdas.len(), 3);
    assert!(shamir_split(secret, 0, 5).is_err());

    let tally = Tally::new();
    let tally_keypair = tally.generate_key_pair();
    let (sk_tally, _) = split_tally_keypair(&tally_keypair);
    let share_bytes = tally
        .split_secret_key(&sk_tally, 2, 4)
        .expect("splitSecretKey");

    let parsed_shares: Vec<(Fr, Fr)> = share_bytes
        .chunks_exact(2 * FR_BYTES)
        .map(|chunk| {
            (
                Fr::from_le_bytes_mod_order(&chunk[..FR_BYTES]),
                Fr::from_le_bytes_mod_order(&chunk[FR_BYTES..2 * FR_BYTES]),
            )
        })
        .collect();

    let recovered_tally =
        shamir_reconstruct(&parsed_shares[..2]).expect("reconstruct tally secret");
    assert_eq!(recovered_tally, Fr::from_le_bytes_mod_order(&sk_tally));
}

#[test]
fn aggregated_votes_decrypt_correctly() {
    let identities: Vec<Identity> = (0..2).map(|_| Identity::create()).collect();
    let election_id = fixed_election_id(77);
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
    let mut public_inputs = Vec::new();

    for (index, identity) in identities.iter().enumerate() {
        let path = census.get_path(index as u32).expect("path");
        let election_package =
            ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package");
        let vote_packet =
            Vote::prove(identity, &ballots[index], &election_package).expect("vote packet");

        assert!(Vote::verify(&vote_packet, &election_package));
        public_inputs.push(vote_packet.public_inputs().expect("public inputs"));
    }

    let sums_flat = sum_ciphertexts_from_public_inputs(&public_inputs);
    let counts = decode_u64_le_vec(
        &tally
            .decrypt(&sums_flat, &sk_tally, identities.len() as u32)
            .expect("tally decrypt"),
    );

    assert_eq!(counts, expected);
}

#[test]
fn protocol_public_outputs_are_stable() {
    let identity =
        Identity::from_secret_key(&encode_canonical_fr(Fr::from(123456u64)))
            .expect("fixed identity");
    let election_id = fixed_election_id(31415);

    let commitment = identity
        .commitment_for_election(&election_id)
        .expect("election commitment");
    let census = Census::create(&commitment).expect("single-leaf census");

    assert_eq!(
        hex::encode(&commitment),
        "ff83c5b8aae466b0c1cb79c9289482e8461797df2c44fca83c36d2a258b28108"
    );
    assert_eq!(
        hex::encode(census.root()),
        "4f16fe6a5ee3ae19c74505991d66bd7e23f20b0f582269b2be9651e6d5925609"
    );
}

#[test]
fn encrypted_vote_points_match_solidity_curve_equation() {
    let identity = Identity::create();
    let election_id = fixed_election_id(2026);
    let commitment = identity
        .commitment_for_election(&election_id)
        .expect("election commitment");
    let census = Census::create(&commitment).expect("single-leaf census");

    let tally = Tally::new();
    let tally_keypair = tally.generate_key_pair();
    let (_, pk_tally) = split_tally_keypair(&tally_keypair);
    let vote_keys_bundle = VoteSetup::create(&pk_tally).expect("vote setup");
    let path = census.get_path(0).expect("path");
    let election_package =
        ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package");
    let vote_packet =
        Vote::prove(&identity, &ballot_for_voter(0), &election_package).expect("vote packet");
    let public_inputs = vote_packet.public_inputs().expect("public inputs");
    let ciphertext_bytes = &public_inputs[common::PROOF_SCALARS_BYTES..];

    for candidate in 0..NUM_CANDIDATES {
        let offset = candidate * common::ELGAMAL_CT_BYTES;
        let rx = Fr::from_le_bytes_mod_order(&ciphertext_bytes[offset..offset + FR_BYTES]);
        let ry =
            Fr::from_le_bytes_mod_order(&ciphertext_bytes[offset + FR_BYTES..offset + 2 * FR_BYTES]);
        let cx = Fr::from_le_bytes_mod_order(
            &ciphertext_bytes[offset + 2 * FR_BYTES..offset + 3 * FR_BYTES],
        );
        let cy = Fr::from_le_bytes_mod_order(
            &ciphertext_bytes[offset + 3 * FR_BYTES..offset + common::ELGAMAL_CT_BYTES],
        );

        assert!(
            solidity_is_on_curve_coords(rx, ry),
            "R[{candidate}] is off-curve for Solidity",
        );
        assert!(
            solidity_is_on_curve_coords(cx, cy),
            "C[{candidate}] is off-curve for Solidity",
        );
    }
}

#![allow(clippy::expect_used, clippy::unwrap_used)]

#[allow(dead_code)]
#[path = "../tests/common/mod.rs"]
mod common;

use std::hint::black_box;
use std::time::{Duration, Instant};

use common::{
    ballot_for_voter, fixed_election_id, flatten, split_tally_keypair,
    sum_ciphertexts_from_public_inputs,
};
use crypto_core::{Census, ElectionPackage, Identity, MembershipSetup, Tally, Vote, VoteSetup};

const PROVE_ITERS: usize = 1;
const VERIFY_ITERS: usize = 5;
const PUBLIC_INPUT_ITERS: usize = 100;
const TALLY_ITERS: usize = 20;

struct VoteFixture {
    identity: Identity,
    ballot: Vec<u8>,
    election_package: ElectionPackage,
    tally: Tally,
    sk_tally: Vec<u8>,
}

fn bench_once<T>(label: &str, mut f: impl FnMut() -> T) -> T {
    let started = Instant::now();
    let value = f();
    let elapsed = started.elapsed();
    println!("{label:20} total={elapsed:?} avg={elapsed:?} iters=1");
    value
}

fn bench_many<T>(label: &str, iterations: usize, mut f: impl FnMut() -> T) -> T {
    assert!(iterations > 0, "iterations must be > 0");
    let started = Instant::now();
    let mut last = None;
    for _ in 0..iterations {
        last = Some(black_box(f()));
    }
    let elapsed = started.elapsed();
    let average = Duration::from_secs_f64(elapsed.as_secs_f64() / iterations as f64);
    println!("{label:20} total={elapsed:?} avg={average:?} iters={iterations}");
    last.expect("at least one iteration")
}

fn build_vote_fixture() -> VoteFixture {
    let identity = Identity::create();
    let election_id = fixed_election_id(7001);
    let commitment = identity
        .commitment_for_election(&election_id)
        .expect("election commitment");
    let commitments_flat = flatten(&[commitment]);
    let census = Census::create(&commitments_flat).expect("census");
    let path = census.get_path(0).expect("path");

    let tally = Tally::new();
    let tally_keypair = tally.generate_key_pair();
    let (sk_tally, tally_public_key) = split_tally_keypair(&tally_keypair);
    let vote_keys_bundle = VoteSetup::create(&tally_public_key).expect("vote setup");
    let election_package =
        ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package");
    let ballot = ballot_for_voter(0);

    VoteFixture {
        identity,
        ballot,
        election_package,
        tally,
        sk_tally: sk_tally.to_vec(),
    }
}

#[inline(never)]
fn run_vote_pipeline_bench() {
    println!("crypto-core bench: vote pipeline");

    bench_once("membership_setup", || {
        MembershipSetup::create().expect("membership setup")
    });

    let fixture = build_vote_fixture();

    let vote_packet = bench_many("vote_prove", PROVE_ITERS, || {
        Vote::prove(
            &fixture.identity,
            &fixture.ballot,
            &fixture.election_package,
        )
        .expect("vote packet")
    });

    bench_many("vote_verify", VERIFY_ITERS, || {
        Vote::verify(&vote_packet, &fixture.election_package)
    });

    let public_inputs = bench_many("public_inputs", PUBLIC_INPUT_ITERS, || {
        vote_packet.public_inputs().expect("public inputs")
    });
    let sums_flat = sum_ciphertexts_from_public_inputs(&[public_inputs.clone(), public_inputs]);
    bench_many("tally_decrypt", TALLY_ITERS, || {
        fixture
            .tally
            .decrypt(&sums_flat, &fixture.sk_tally, 2)
            .expect("tally decrypt")
    });
}

fn main() {
    run_vote_pipeline_bench();
}

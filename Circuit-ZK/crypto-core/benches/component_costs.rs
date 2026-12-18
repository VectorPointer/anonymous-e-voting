#![allow(clippy::expect_used, clippy::unwrap_used)]

#[allow(dead_code)]
#[path = "../tests/common/mod.rs"]
mod common;

use std::hint::black_box;
use std::time::{Duration, Instant};

use common::{fixed_election_id, split_tally_keypair};
use crypto_core::{Census, ElectionPackage, Identity, MembershipSetup, Tally, VoteSetup};

const IDENTITY_ITERS: usize = 500;
const COMMITMENT_ITERS: usize = 2_000;
const KEYGEN_ITERS: usize = 500;
const SMALL_CENSUS_ITERS: usize = 200;
const LARGE_CENSUS_ITERS: usize = 50;
const PATH_ITERS: usize = 1_000;
const PACKAGE_ITERS: usize = 2_000;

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

fn repeated_commitments(commitment: &[u8], count: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(commitment.len() * count);
    for _ in 0..count {
        out.extend_from_slice(commitment);
    }
    out
}

#[inline(never)]
fn run_component_costs_bench() {
    println!("crypto-core bench: component costs");

    bench_many("identity_create", IDENTITY_ITERS, Identity::create);

    let identity = Identity::create();
    let election_id = fixed_election_id(9001);
    let election_commitment = bench_many("election_commitment", COMMITMENT_ITERS, || {
        identity
            .commitment_for_election(&election_id)
            .expect("election commitment")
    });

    let single_leaf = repeated_commitments(&election_commitment, 1);
    let census_32 = repeated_commitments(&election_commitment, 32);
    let census_256 = repeated_commitments(&election_commitment, 256);
    let census_1024 = repeated_commitments(&election_commitment, 1_024);

    bench_many("census_create_1", SMALL_CENSUS_ITERS, || {
        Census::create(&single_leaf).expect("census")
    });
    bench_many("census_create_32", SMALL_CENSUS_ITERS, || {
        Census::create(&census_32).expect("census")
    });
    bench_many("census_create_256", LARGE_CENSUS_ITERS, || {
        Census::create(&census_256).expect("census")
    });
    let census = bench_many("census_create_1024", LARGE_CENSUS_ITERS, || {
        Census::create(&census_1024).expect("census")
    });

    bench_many("census_get_path", PATH_ITERS, || {
        census.get_path(black_box(777)).expect("path")
    });

    let tally = Tally::new();
    let tally_keypair = bench_many("tally_keygen", KEYGEN_ITERS, || tally.generate_key_pair());
    let (_, tally_public_key) = split_tally_keypair(&tally_keypair);

    bench_once("membership_setup", || {
        MembershipSetup::create().expect("membership setup")
    });
    let vote_keys_bundle = bench_once("vote_setup", || {
        VoteSetup::create(&tally_public_key).expect("vote setup")
    });

    let path = census.get_path(0).expect("path");
    bench_many("election_package", PACKAGE_ITERS, || {
        ElectionPackage::create(&election_id, &path, &vote_keys_bundle).expect("election package")
    });
}

fn main() {
    run_component_costs_bench();
}

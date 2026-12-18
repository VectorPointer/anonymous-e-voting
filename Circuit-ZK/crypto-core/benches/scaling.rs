//! ZK scaling benchmark — outputs CSV rows for graphing.
//!
//! Each row: num_candidates,merkle_depth,max_voters,operation,num_voters,iters,avg_ms
//!
//! Run via the orchestration script:
//!   scripts/run_zk_scaling_bench.sh
//!
//! Or directly for current build params:
//!   cargo bench --bench scaling 2>/dev/null

#![allow(clippy::expect_used, clippy::unwrap_used)]

#[allow(dead_code)]
#[path = "../tests/common/mod.rs"]
mod common;

use std::hint::black_box;
use std::time::Instant;

use common::{
    ballot_for_voter, fixed_election_id, flatten, split_tally_keypair,
    sum_ciphertexts_from_public_inputs,
};
use crypto_core::{
    Census, ElectionPackage, Identity, MembershipSetup, Tally, Vote, VoteSetup,
    CIRCUIT_MERKLE_DEPTH, MAX_VOTERS, NUM_CANDIDATES,
};

// ── Iteration counts ─────────────────────────────────────────────────────────

// 1 prove iter keeps the sweep fast; each Groth16 prove is deterministic enough.
const PROVE_ITERS: usize = 1;
const VERIFY_ITERS: usize = 10;
const TALLY_ITERS: usize = 5;

// Voter counts for tally aggregation (runtime scaling, no recompile needed).
const TALLY_SUM_VOTERS: &[usize] = &[1, 10, 100, 1_000, 10_000, 100_000, 1_000_000];

// Simulated max_voters for BSGS decrypt — covers from small to Spanish general election scale.
// These are runtime params so any binary can benchmark all of them.
const TALLY_DECRYPT_SIM_VOTERS: &[u32] = &[
    1_024,        // 2^10  — small pilot election
    16_384,       // 2^14  — municipal election
    65_536,       // 2^16  — large municipality
    262_144,      // 2^18  — mid-size autonomous community
    1_048_576,    // 2^20  — Catalan elections (~5M registered)
    4_194_304,    // 2^22
    16_777_216,   // 2^24  — near Spain's ~37M threshold
    33_554_432,   // 2^25  — full Spanish general election scale
];

// ── CSV output ────────────────────────────────────────────────────────────────

fn row(op: &str, num_voters: usize, iters: usize, avg_ms: f64) {
    println!(
        "{NUM_CANDIDATES},{CIRCUIT_MERKLE_DEPTH},{MAX_VOTERS},{op},{num_voters},{iters},{avg_ms:.4}"
    );
}

// ── Timing helpers ────────────────────────────────────────────────────────────

fn time_ms<T>(iters: usize, mut f: impl FnMut() -> T) -> f64 {
    assert!(iters > 0);
    let t = Instant::now();
    for _ in 0..iters {
        black_box(f());
    }
    t.elapsed().as_secs_f64() * 1000.0 / iters as f64
}

// ── Fixture ───────────────────────────────────────────────────────────────────

struct Fixture {
    identity: Identity,
    ballot: Vec<u8>,
    election_package: ElectionPackage,
    tally: Tally,
    sk_tally: Vec<u8>,
    public_inputs: Vec<u8>,
    sum_flat: Vec<u8>,
}

fn build_fixture() -> Fixture {
    let identity = Identity::create();
    let election_id = fixed_election_id(42_001);
    let commitment = identity
        .commitment_for_election(&election_id)
        .expect("commitment");
    let commitments_flat = flatten(&[commitment]);
    let census = Census::create(&commitments_flat).expect("census");
    let path = census.get_path(0).expect("path");

    let tally = Tally::new();
    let keypair = tally.generate_key_pair();
    let (sk_bytes, tally_pk) = split_tally_keypair(&keypair);
    let vote_keys = VoteSetup::create(&tally_pk).expect("vote setup");
    let election_package =
        ElectionPackage::create(&election_id, &path, &vote_keys).expect("election package");

    let ballot = ballot_for_voter(0);
    let vote_packet = Vote::prove(&identity, &ballot, &election_package).expect("vote packet");
    let public_inputs = vote_packet.public_inputs().expect("public inputs");
    let sum_flat = sum_ciphertexts_from_public_inputs(&[public_inputs.clone()]);

    Fixture {
        identity,
        ballot,
        election_package,
        tally,
        sk_tally: sk_bytes.to_vec(),
        public_inputs,
        sum_flat,
    }
}

// ── Main ──────────────────────────────────────────────────────────────────────

fn main() {
    // 1. Groth16 membership setup (K=0).
    let ms = time_ms(1, || MembershipSetup::create().expect("membership setup"));
    row("membership_setup", 0, 1, ms);

    // 2. Build fixture (VoteSetup + one prove to get public_inputs).
    let fixture = build_fixture();

    // 3. VoteSetup (proving/verifying key for K candidates).
    let keypair2 = fixture.tally.generate_key_pair();
    let (_, tally_pk2) = split_tally_keypair(&keypair2);
    let ms = time_ms(1, || VoteSetup::create(&tally_pk2).expect("vote setup"));
    row("vote_setup", 0, 1, ms);

    // 4. Vote::prove — one Groth16 proof per voter.
    let ms = time_ms(PROVE_ITERS, || {
        Vote::prove(&fixture.identity, &fixture.ballot, &fixture.election_package)
            .expect("vote prove")
    });
    row("vote_prove", 1, PROVE_ITERS, ms);

    // 5. Vote::verify.
    let vp = Vote::prove(&fixture.identity, &fixture.ballot, &fixture.election_package)
        .expect("vote packet for verify");
    let ms = time_ms(VERIFY_ITERS, || Vote::verify(&vp, &fixture.election_package));
    row("vote_verify", 1, VERIFY_ITERS, ms);

    // 6. Tally aggregation: sum N voters' ciphertexts (no recompile needed).
    let pi = fixture.public_inputs.clone();
    for &n in TALLY_SUM_VOTERS {
        let inputs: Vec<Vec<u8>> = vec![pi.clone(); n];
        let ms = time_ms(TALLY_ITERS, || sum_ciphertexts_from_public_inputs(&inputs));
        row("tally_sum", n, TALLY_ITERS, ms);
    }

    // 7. Tally decrypt: BSGS with varying max_voters — simulates state-level scale.
    //    A 1-voter ciphertext encrypts 0 or 1 per candidate, always within [0, max_voters].
    for &mv in TALLY_DECRYPT_SIM_VOTERS {
        let ms = time_ms(TALLY_ITERS, || {
            fixture
                .tally
                .decrypt(&fixture.sum_flat, &fixture.sk_tally, mv)
                .expect("tally decrypt")
        });
        row("tally_decrypt_sim", mv as usize, TALLY_ITERS, ms);
    }
}

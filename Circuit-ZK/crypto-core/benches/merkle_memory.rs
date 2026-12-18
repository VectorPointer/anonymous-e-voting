//! Answers the question: "Were crashes caused by Merkle tree memory usage?"
//!
//! Measures peak RSS (VmHWM from /proc/self/status) and wall time for:
//!   1. Census::create at different census sizes
//!   2. The snapshot path (hex-string parsing → tree build, as done in the browser)
//!   3. MembershipSetup::create (Groth16 proving-key load)
//!   4. Vote::prove (Groth16 prover)
//!
//! The verdict section prints a data-driven conclusion about the crash cause.

#![allow(clippy::expect_uses, clippy::unwrap_used)]

use std::hint::black_box;
use std::time::Instant;

#[allow(dead_code)]
#[path = "../tests/common/mod.rs"]
mod common;

use common::{ballot_for_voter, fixed_election_id, flatten, split_tally_keypair};
use crypto_core::{
    Census, ElectionPackage, Identity, MembershipSetup, MerklePath, Tally, Vote, VoteSetup,
    CIRCUIT_MERKLE_DEPTH, FR_BYTES, MAX_VOTERS,
};

// ── /proc/self/status helpers ────────────────────────────────────────────────

fn parse_proc_status_kb(field: &str) -> u64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| {
            s.lines()
                .find(|l| l.starts_with(field))
                .and_then(|l| l.split_whitespace().nth(1))
                .and_then(|n| n.parse().ok())
        })
        .unwrap_or(0)
}

/// Current resident set size in KB (VmRSS).
fn rss_kb() -> u64 {
    parse_proc_status_kb("VmRSS:")
}

/// Peak RSS ever seen (VmHWM). Monotonically increasing — never decreases.
fn hwm_kb() -> u64 {
    parse_proc_status_kb("VmHWM:")
}

// ── Measurement helpers ──────────────────────────────────────────────────────

struct Measurement {
    time_ms: f64,
    /// Delta in VmHWM — peak RSS added by this operation.
    peak_rss_delta_kb: i64,
    /// Delta in VmRSS after the operation — how much stays resident.
    retained_rss_delta_kb: i64,
}

fn measure<T>(f: impl FnOnce() -> T) -> (T, Measurement) {
    let rss_before = rss_kb() as i64;
    let hwm_before = hwm_kb() as i64;
    let t = Instant::now();
    let val = black_box(f());
    let elapsed = t.elapsed();
    let rss_after = rss_kb() as i64;
    let hwm_after = hwm_kb() as i64;
    (
        val,
        Measurement {
            time_ms: elapsed.as_secs_f64() * 1000.0,
            peak_rss_delta_kb: hwm_after - hwm_before,
            retained_rss_delta_kb: rss_after - rss_before,
        },
    )
}

/// Generates `count` distinct canonical Fr elements as a flat byte slice.
/// Values are small positive integers, safely within the BN254 field modulus.
fn make_flat_commitments(count: usize) -> Vec<u8> {
    let mut out = vec![0u8; count * FR_BYTES];
    for (i, chunk) in out.chunks_exact_mut(FR_BYTES).enumerate() {
        let idx = i + 1; // non-zero to avoid the zero-hash padding sentinel
        chunk[0] = (idx & 0xFF) as u8;
        chunk[1] = ((idx >> 8) & 0xFF) as u8;
        chunk[2] = ((idx >> 16) & 0xFF) as u8;
    }
    out
}

fn print_row(label: &str, m: &Measurement) {
    println!(
        "  {:<30}  time={:>8.1}ms  peak_rss={:>+8}KB  retained={:>+8}KB",
        label, m.time_ms, m.peak_rss_delta_kb, m.retained_rss_delta_kb
    );
}

// ── Main ─────────────────────────────────────────────────────────────────────

fn main() {
    println!("=== merkle_memory benchmark ===");
    println!(
        "Circuit params: CIRCUIT_MERKLE_DEPTH={CIRCUIT_MERKLE_DEPTH}  MAX_VOTERS={MAX_VOTERS}"
    );
    println!("Measuring via /proc/self/status (VmHWM = peak RSS, VmRSS = retained RSS)");
    println!();

    // ── 1. Theoretical tree size ─────────────────────────────────────────────
    println!("--- Theoretical tree memory (all levels, native Fr elements) ---");
    let mut total_nodes = 0usize;
    let mut level_size = MAX_VOTERS;
    for d in 0..=CIRCUIT_MERKLE_DEPTH {
        let level_bytes = level_size * FR_BYTES;
        println!(
            "  Level {d:2}: {level_size:6} nodes × {FR_BYTES} B = {:>8.1} KB",
            level_bytes as f64 / 1024.0
        );
        total_nodes += level_size;
        if level_size > 1 {
            level_size = level_size.div_ceil(2);
        } else {
            break;
        }
    }
    let total_tree_bytes = total_nodes * FR_BYTES;
    println!(
        "  All levels: {total_nodes} nodes × {FR_BYTES} B = {:.2} KB  ({:.4} MB)\n",
        total_tree_bytes as f64 / 1024.0,
        total_tree_bytes as f64 / (1024.0 * 1024.0)
    );

    // ── 2. Census::create at various sizes ───────────────────────────────────
    println!("--- Census::create (raw bytes) ---");
    println!(
        "  NOTE: VmHWM is monotonically increasing — delta shows memory added by this call."
    );
    let sizes = [1usize, 10, 50, 100, 256, 512, MAX_VOTERS];
    for &n in &sizes {
        let flat = make_flat_commitments(n);
        // Warm-up: initialise any lazy statics so they don't skew the measurement.
        let _ = Census::create(&flat).unwrap();
        let (_, m) = measure(|| Census::create(&flat).unwrap());
        print_row(&format!("{n} voters"), &m);
    }
    println!();

    // ── 3. Snapshot path (hex string parse + tree build) ─────────────────────
    println!("--- fromSnapshot path (hex-string parse → Census::create) ---");
    println!("  Simulates the browser receiving a JSON array of 0x-prefixed hex commitments.");
    for &n in &sizes {
        let flat = make_flat_commitments(n);
        let hex_strings: Vec<String> = flat
            .chunks_exact(FR_BYTES)
            .map(|chunk| {
                let mut s = String::with_capacity(2 + FR_BYTES * 2);
                s.push_str("0x");
                for b in chunk {
                    s.push_str(&format!("{b:02x}"));
                }
                s
            })
            .collect();

        let (_, m) = measure(|| {
            let mut decoded = Vec::with_capacity(n * FR_BYTES);
            for hex in &hex_strings {
                let stripped = hex.trim_start_matches("0x");
                for i in (0..stripped.len()).step_by(2) {
                    decoded.push(u8::from_str_radix(&stripped[i..i + 2], 16).unwrap());
                }
            }
            Census::create(&decoded).unwrap()
        });
        print_row(&format!("{n} voters (snapshot)"), &m);
    }
    println!();

    // ── 4. Groth16 components for comparison ─────────────────────────────────
    println!("--- Groth16 proof components (comparison baseline) ---");

    let (setup, m_setup) = measure(|| MembershipSetup::create().unwrap());
    print_row("MembershipSetup::create", &m_setup);

    let identity = Identity::create();
    let election_id = fixed_election_id(7001);
    let commitment = identity.commitment_for_election(&election_id).unwrap();
    let flat_one = flatten(&[commitment]);
    let census = Census::create(&flat_one).unwrap();
    let path = census.get_path(0).unwrap();
    let tally = Tally::new();
    let keypair = tally.generate_key_pair();
    let (_, tally_pk) = split_tally_keypair(&keypair);
    let vote_keys = VoteSetup::create(&tally_pk).unwrap();
    let pkg = ElectionPackage::create(&election_id, &path, &vote_keys).unwrap();
    let ballot = ballot_for_voter(0);

    let (_, m_prove) = measure(|| Vote::prove(&identity, &ballot, &pkg).unwrap());
    print_row("Vote::prove", &m_prove);
    drop(setup);
    println!();

    // ── 5. Old vs new client flow ────────────────────────────────────────────
    println!("--- Old vs new client-side flow (what the mobile browser has to do) ---");
    println!("  OLD: browser builds full Merkle tree to extract its own path.");
    println!("  NEW: server builds tree (cached); browser only verifies the received path.");

    let flat_max = make_flat_commitments(MAX_VOTERS);
    let _ = Census::create(&flat_max).unwrap();

    // Old client flow: Census::create (full tree build) + get_path
    let (census_for_path, m_old_build) = measure(|| Census::create(&flat_max).unwrap());
    let (path, m_old_getpath) = measure(|| census_for_path.get_path(777).unwrap());
    println!(
        "  OLD Census::create ({MAX_VOTERS} voters):  time={:>8.1}ms  peak_rss={:>+8}KB",
        m_old_build.time_ms, m_old_build.peak_rss_delta_kb
    );
    println!(
        "  OLD census.get_path(777):             time={:>8.3}ms  peak_rss={:>+8}KB",
        m_old_getpath.time_ms, m_old_getpath.peak_rss_delta_kb
    );
    println!(
        "  OLD total:                            time={:>8.1}ms",
        m_old_build.time_ms + m_old_getpath.time_ms
    );
    println!();

    // New client flow: only MerklePath::new (path verification = depth Poseidon2 hashes)
    let commitment = path.commitment();
    let merkle_root = path.merkle_root();
    let siblings_flat = path.siblings_flat();
    let path_indices = path.path_indices();

    let (_, m_new_verify) = measure(|| {
        MerklePath::new(&commitment, &merkle_root, &siblings_flat, &path_indices).unwrap()
    });
    println!(
        "  NEW MerklePath::new (verify only):    time={:>8.3}ms  peak_rss={:>+8}KB",
        m_new_verify.time_ms, m_new_verify.peak_rss_delta_kb
    );

    // New server-side amortized: get_path only (Census already cached after first election open)
    let (_, m_server_getpath) = measure(|| census_for_path.get_path(777).unwrap());
    println!(
        "  NEW server get_path (post-cache):     time={:>8.3}ms  peak_rss={:>+8}KB",
        m_server_getpath.time_ms, m_server_getpath.peak_rss_delta_kb
    );
    println!();

    let speedup = (m_old_build.time_ms + m_old_getpath.time_ms) / m_new_verify.time_ms.max(0.001);
    println!(
        "  Client speedup: {speedup:.0}× faster  ({:.3}ms vs {:.1}ms)",
        m_new_verify.time_ms,
        m_old_build.time_ms + m_old_getpath.time_ms
    );
    println!();

    // ── 5b. Alternative: request ALL paths (perfect privacy) ─────────────────
    println!("--- Alternative: request ALL {MAX_VOTERS} paths (perfect privacy) ---");
    println!("  Server generates every path; client downloads all and discards the rest.");

    let (all_paths, m_all_paths) = measure(|| {
        (0..census_for_path.leaf_count())
            .map(|i| {
                let p = census_for_path.get_path(i).unwrap();
                let bytes = p.siblings_flat().len() + p.path_indices().len()
                    + p.commitment().len() + p.merkle_root().len();
                bytes
            })
            .sum::<usize>()
    });
    // Hex-encoded JSON payload estimate: each byte → 2 hex chars + "0x" prefix,
    // plus per-sibling object overhead ({hash,position} ≈ 90 chars each).
    let hex_payload_kb = (all_paths * 2 + MAX_VOTERS * (CIRCUIT_MERKLE_DEPTH * 90 + 80)) / 1024;
    println!(
        "  Server compute (all {} get_path):  time={:.1}ms  peak_rss={:>+}KB",
        census_for_path.leaf_count(), m_all_paths.time_ms, m_all_paths.peak_rss_delta_kb
    );
    println!("  Raw path bytes:      {} KB", all_paths / 1024);
    println!("  Estimated JSON payload: ~{hex_payload_kb} KB  (~{} MB)", hex_payload_kb / 1024);
    println!();

    let k_size_kb = (5 * (CIRCUIT_MERKLE_DEPTH * 90 + 80)) / 1024;
    println!("  Bandwidth comparison:");
    println!("    All paths (N={MAX_VOTERS}):  ~{hex_payload_kb} KB  — perfect privacy");
    println!("    k=5 batch:                 ~{k_size_kb} KB  — 1/5 guessing probability");
    println!("    Old snapshot:              ~{} KB  — anonymous (public file)",
        (MAX_VOTERS * 66 + 200) / 1024);
    println!();

    // ── 5c. k trade-off: bandwidth vs guessing probability ───────────────────
    println!("--- k trade-off: bandwidth vs guessing probability (N={MAX_VOTERS}) ---");
    println!("  sqrt(N) = {:.0}", (MAX_VOTERS as f64).sqrt());
    println!();
    println!("  {:<6} {:>14} {:>14} {:>16} {:>14}", "k", "bandwidth_KB", "server_ms", "guess_prob", "entropy_bits");
    println!("  {}", "-".repeat(68));

    // Measure server compute once per-path then multiply.
    let ns_per_path = {
        let t = Instant::now();
        for i in 0..100 {
            black_box(census_for_path.get_path(i % census_for_path.leaf_count()).unwrap());
        }
        t.elapsed().as_secs_f64() * 1000.0 / 100.0  // ms per path
    };

    // Path size: commitment(32) + root(32) + siblings(depth×32) + dirs(depth) bytes, hex-encoded
    // JSON overhead adds roughly 90 chars per sibling entry.
    let path_json_bytes = 2 * (32 * 2 + 2)  // commitment + merkleRoot hex
        + CIRCUIT_MERKLE_DEPTH * (32 * 2 + 2 + 90)  // siblings
        + 80;  // object overhead

    let k_values = {
        let sqrt_n = (MAX_VOTERS as f64).sqrt() as usize;
        let mut ks = vec![1usize, 5, 10, sqrt_n];
        // add powers of 2 up to N
        let mut p = 1usize;
        while p <= MAX_VOTERS {
            if !ks.contains(&p) { ks.push(p); }
            p *= 2;
        }
        ks.sort_unstable();
        ks
    };

    for k in &k_values {
        let bw_kb = k * path_json_bytes / 1024;
        let server_ms = *k as f64 * ns_per_path;
        let guess_prob = 1.0 / *k as f64;
        let entropy = (*k as f64).log2();
        let marker = if *k == (MAX_VOTERS as f64).sqrt() as usize { " ← sqrt(N)" } else { "" };
        println!(
            "  {k:<6} {:>14} {:>14.3} {:>15.1}% {:>12.1}{marker}",
            format!("~{bw_kb} KB"), server_ms, guess_prob * 100.0, entropy
        );
    }
    println!();

    // ── 6. Verdict ────────────────────────────────────────────────────────────
    println!("--- Verdict ---");
    // Reuse measurements already taken above.
    let tree_mb   = m_old_build.peak_rss_delta_kb as f64 / 1024.0;
    let verify_mb = m_new_verify.peak_rss_delta_kb as f64 / 1024.0;
    let setup_mb  = m_setup.peak_rss_delta_kb as f64 / 1024.0;
    let prove_mb  = m_prove.peak_rss_delta_kb as f64 / 1024.0;

    println!(
        "  OLD client Census::create ({MAX_VOTERS}): {tree_mb:+.2} MB peak RSS delta"
    );
    println!("  NEW client MerklePath verify:    {verify_mb:+.4} MB peak RSS delta");
    println!("  MembershipSetup (Groth16 pk):    {setup_mb:+.1} MB peak RSS delta");
    println!("  Vote::prove (Groth16 prover):    {prove_mb:+.1} MB peak RSS delta");
    println!();

    // Mobile browsers (Chrome/Safari) typically OOM around 300–500 MB WASM heap.
    const MOBILE_BUDGET_MB: f64 = 400.0;

    if tree_mb.abs() > 10.0 {
        println!("  [CONFIRMED] Merkle tree uses {tree_mb:.1} MB — could contribute to crashes.");
    } else {
        println!("  [DISMISSED] Merkle tree uses only {tree_mb:.2} MB — NOT the crash cause.");
        println!("              Theoretical max: {:.2} MB (all levels, Fr elements)", total_tree_bytes as f64 / (1024.0 * 1024.0));
    }

    if setup_mb > MOBILE_BUDGET_MB * 0.5 {
        println!("  [CONFIRMED] MembershipSetup uses {setup_mb:.0} MB — likely exceeds mobile budget ({MOBILE_BUDGET_MB:.0} MB).");
    } else if setup_mb > 50.0 {
        println!("  [WARNING]   MembershipSetup uses {setup_mb:.0} MB — marginal for low-end devices.");
    } else {
        println!("  [OK]        MembershipSetup uses {setup_mb:.0} MB — within typical mobile budget.");
    }

    if prove_mb > MOBILE_BUDGET_MB * 0.5 {
        println!("  [CONFIRMED] Vote::prove uses {prove_mb:.0} MB — likely exceeds mobile budget.");
    } else if prove_mb > 50.0 {
        println!("  [WARNING]   Vote::prove uses {prove_mb:.0} MB — marginal for low-end devices.");
    } else {
        println!("  [OK]        Vote::prove uses {prove_mb:.0} MB — within typical mobile budget.");
    }
}

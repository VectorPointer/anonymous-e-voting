#!/usr/bin/env bash
# run_zk_scaling_bench.sh — sweep NUM_CANDIDATES × MERKLE_TREE_DEPTH for ZK timings.
#
# Output: results/zk_scaling.csv
#
# Usage:
#   ./scripts/run_zk_scaling_bench.sh            # full sweep
#   ./scripts/run_zk_scaling_bench.sh --quick    # fast subset

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="$REPO_ROOT/Circuit-ZK/crypto-core"
OUTPUT_DIR="$REPO_ROOT/results"
OUTPUT_CSV="$OUTPUT_DIR/zk_scaling.csv"

# Full sweep: candidates × depth combinations.
# K=2..20 covers everything from a binary referendum to a multi-party election.
# depth=10..20 covers 1024 to 1M max voters.
CANDIDATES=(2 4 6 8 10 12 15 20)
DEPTHS=(10 12 14 16 18 20)

if [[ "${1-}" == "--quick" ]]; then
    CANDIDATES=(2 6 12)
    DEPTHS=(10 14)
    echo "[quick mode] candidates=${CANDIDATES[*]}  depths=${DEPTHS[*]}"
fi

mkdir -p "$OUTPUT_DIR"

HEADER="num_candidates,merkle_depth,max_voters,operation,num_voters,iters,avg_ms"
echo "$HEADER" > "$OUTPUT_CSV"
echo "Writing results to $OUTPUT_CSV"
echo ""

TOTAL=$(( ${#CANDIDATES[@]} * ${#DEPTHS[@]} ))
RUN=0

for candidates in "${CANDIDATES[@]}"; do
    for depth in "${DEPTHS[@]}"; do
        RUN=$(( RUN + 1 ))
        max_voters=$(( 1 << depth ))
        echo "[$RUN/$TOTAL] K=$candidates  depth=$depth  max_voters=$max_voters"

        NUM_CANDIDATES="$candidates" \
        MERKLE_TREE_DEPTH="$depth" \
        VOTES_PER_VOTER=1 \
            cargo bench \
                --bench scaling \
                --manifest-path "$CRATE_DIR/Cargo.toml" \
                2>&1 \
            | grep -E '^[0-9]+,' \
            >> "$OUTPUT_CSV"

        echo "  done"
    done
done

echo ""
echo "Sweep complete. Results: $OUTPUT_CSV"
echo "Rows: $(( $(wc -l < "$OUTPUT_CSV") - 1 ))"

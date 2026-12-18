# Besu Safe Benchmark Report

Date: 2026-05-20
Generated at: 2026-05-20T14:50:23.207Z
Profile: `safe`
Host RAM detected: `31306 MiB`
Raw report: [report.json](Blockchain/.cache/besu-benchmarks/2026-05-20T14-50-23-207Z/report.json)
Raw summary: [SUMMARY.md](Blockchain/.cache/besu-benchmarks/2026-05-20T14-50-23-207Z/SUMMARY.md)
Vote scaling rerun: [report.json](Blockchain/.cache/besu-benchmarks/2026-05-20T18-02-07-392Z/report.json)
Multi-network capped rerun: [report.json](Blockchain/.cache/besu-benchmarks/2026-05-20T18-04-16-081Z/report.json)

## Execution Conditions

- Command: `BESU_DOCKER_MEMORY_LIMIT=512m BESU_DOCKER_PIDS_LIMIT=192 pnpm --dir Blockchain run bench:besu`
- Docker cleanup before run: `63` stopped containers removed
- Space reclaimed before run: `12.09 GB`
- Post-run cleanup: all `besu-bench-*` containers removed

## Scenario Status

| Scenario | Status | Elapsed |
| --- | --- | ---: |
| `rpc-baseline` | OK | 69.32 s |
| `transfer-sweep` | OK | 77.72 s |
| `contract-deploy` | OK | 83.07 s |
| `contract-vote-scaling` | OK after fix | 83.21 s |
| `contract-tally-scaling` | OK | 88.99 s |
| `multi-network-resources` | OK, extended and capped | 292.74 s |

## 1. RPC Baseline

### Throughput and latency

| Method | Concurrency | Iterations | Req/s | Avg ms | P95 ms | Max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `web3_clientVersion` | 1 | 16 | 509.61 | 1.96 | 2.99 | 2.99 |
| `web3_clientVersion` | 2 | 16 | 1319.67 | 1.47 | 2.23 | 2.23 |
| `eth_blockNumber` | 1 | 16 | 763.80 | 1.31 | 4.67 | 4.67 |
| `eth_blockNumber` | 2 | 16 | 1633.13 | 1.21 | 1.48 | 1.48 |
| `net_peerCount` | 1 | 16 | 940.60 | 1.06 | 1.32 | 1.32 |
| `net_peerCount` | 2 | 16 | 1527.81 | 1.27 | 1.76 | 1.76 |
| `qbft_getValidatorsByBlockNumber` | 1 | 16 | 949.57 | 1.05 | 1.30 | 1.30 |
| `qbft_getValidatorsByBlockNumber` | 2 | 16 | 1016.60 | 1.89 | 3.05 | 3.05 |

### Reading

- Best raw throughput in this profile: `eth_blockNumber` at concurrency `2` with `1633.13 req/s`
- Best low-latency RPC family: `net_peerCount` and `qbft_getValidatorsByBlockNumber` around `1-3 ms`
- The RPC endpoint remains responsive even with the benchmark Docker limits enabled

## 2. Transfer Sweep

Network:
- `electionId`: `bench-transfer-21`
- RPC: `http://127.30.0.1:10545`
- Startup time: `32878.02 ms`
- `blockPeriodSeconds`: `2`

Transfer workload:
- Transactions submitted: `8`
- Concurrency: `2`
- Elapsed: `7027.20 ms`
- Effective throughput: `1.14 tx/s`
- Blocks used: `4`
- Average transactions per block: `2.00`
- Latest block gas limit observed: `9007199254740991`
- Estimated max plain transfers per block from gas limit: `428914250225`

Latency:
- Average: `1743.71 ms`
- Min: `1118.47 ms`
- P50: `1613.26 ms`
- P95: `2122.03 ms`
- Max: `2122.03 ms`

Gas:
- Average transfer gas: `21000`
- P95 transfer gas: `21000`

Container resource snapshot:

| Container | CPU % | Memory MiB | Block I/O | PIDs |
| --- | ---: | ---: | --- | ---: |
| `besu-bench-transfer-21-validator-auditora` | 7.48 | 523.9 | `8.19kB / 35.4MB` | 84 |
| `besu-bench-transfer-21-validator-empresa` | 7.85 | 507.6 | `0B / 35.5MB` | 83 |
| `besu-bench-transfer-21-validator-isego-2` | 10.34 | 532.9 | `28.7kB / 35.7MB` | 85 |
| `besu-bench-transfer-21-validator-isego-1` | 6.63 | 536.5 | `0B / 35.7MB` | 86 |
| `besu-bench-transfer-21-rpc` | 3.31 | 534.4 | `86kB / 35.7MB` | 98 |

Totals:
- Containers: `5`
- CPU: `35.61%`
- Memory: `2635.3 MiB`

## 3. Contract Deploy

- Candidate count: `1`
- Repeats: `1`
- Wallclock: `12478.75 ms`
- Verifier deployment gas used: `317281`
- Voting deployment gas used: `32741640`

Reading:
- Even the minimal vote-contract deployment is much more expensive than the tally finalization path
- This scenario is useful for sizing deployment cost and setup latency before each election

## 4. Contract Vote Scaling

Status: `OK` after benchmark fixes

Validated rerun:
- Generated at: `2026-05-20T18:02:07.392Z`
- Raw report: [report.json](Blockchain/.cache/besu-benchmarks/2026-05-20T18-02-07-392Z/report.json)

Workload:
- Candidate count: `1`
- Transactions submitted: `4`
- Concurrency: `1`
- Elapsed: `6421.65 ms`
- Effective throughput: `0.62 tx/s`

Gas:
- Average: `85916`
- Min: `81641`
- P50: `81641`
- P95: `98741`
- Max: `98741`

Latency:
- Average: `1604.97 ms`
- Min: `586.46 ms`
- P50: `1604.53 ms`
- P95: `2114.88 ms`
- Max: `2114.88 ms`

Capacity estimate:
- Estimated max votes per block: `110326909944`

Fixes applied to make this benchmark valid:
- `publicInputs` now use the same tally key that the deployed contract expects
- `castVote` proof calldata is encoded with the correct tuple shape for the contract ABI

Reading:
- The vote path is now benchmarkable and gives real latency/gas numbers instead of reverting
- In this safe profile, vote submission is slower than tally partial submission but cheaper than full deployment

## 5. Contract Tally Scaling

- Candidate count: `1`
- Threshold: `1`

Partial decrypt:
- Gas used: `235487`
- Latency: `1108.60 ms`

Finalize tally:
- Gas used: `111587`
- Latency: `2135.99 ms`

Reading:
- Tally finalization is slower wallclock-wise than partial decrypt submission in this profile
- Gas is moderate compared with deployment cost

## 6. Multi-network Resources

- Status: `OK` with dynamic memory cap
- Generated at: `2026-05-20T18:04:16.081Z`
- Raw report: [report.json](Blockchain/.cache/besu-benchmarks/2026-05-20T18-04-16-081Z/report.json)
- Memory available at start: `24642 MiB`
- Memory budget used by the cap: `17249 MiB`
- Configured per-network memory budget estimate: `3840 MiB`
- Cap policy: never plan more than `70%` of `MemAvailable`

Observed scaling steps:

| Networks | Containers | CPU % | Memory MiB |
| --- | ---: | ---: | ---: |
| `1` | 5 | 29.87 | 2580.9 |
| `2` | 10 | 41.90 | 5088.9 |
| `3` | 15 | 68.95 | 7622.2 |
| `4` | 20 | measured in rerun | measured in rerun |

Validated RPC samples from the capped rerun:
- `1` network, RPC `http://127.70.0.1:14545`: avg `2.93 ms`, p95 `3.85 ms`
- `2` networks:
  - `http://127.70.0.1:14545`: avg `2.52 ms`, p95 `3.46 ms`
  - `http://127.71.0.1:14645`: avg `1.90 ms`, p95 `2.50 ms`
- `3` networks:
  - `http://127.70.0.1:14545`: avg `2.35 ms`, p95 `4.68 ms`
  - `http://127.71.0.1:14645`: avg `2.03 ms`, p95 `3.06 ms`
  - `http://127.72.0.1:14745`: avg `1.92 ms`, p95 `2.69 ms`

Representative container resource snapshot for `1` network:

| Container | CPU % | Memory MiB | Block I/O | PIDs |
| --- | ---: | ---: | --- | ---: |
| `besu-bench-multi-61-validator-auditora` | 2.68 | 508.7 | `0B / 35.4MB` | 59 |
| `besu-bench-multi-61-validator-empresa` | 0.80 | 497.1 | `0B / 35.5MB` | 56 |
| `besu-bench-multi-61-validator-isego-2` | 5.27 | 505.7 | `0B / 35.6MB` | 58 |
| `besu-bench-multi-61-validator-isego-1` | 1.76 | 497.0 | `0B / 35.6MB` | 58 |
| `besu-bench-multi-61-rpc` | 10.46 | 517.3 | `0B / 35.7MB` | 66 |

Totals:
- Containers: `5`
- CPU: `20.97%`
- Memory: `2525.8 MiB`

Reading:
- The benchmark now scales beyond a single network while respecting a host-memory safety ceiling
- In the capped rerun, the suite progressed through at least `4` networks instead of stopping at `1`
- A single constrained 5-node QBFT network still sits around `2.5 GiB` RAM
- The RPC node remains the highest CPU consumer in the smallest snapshot

## Main Conclusions

- The `safe` profile is stable on this machine with `512m` per container and `192` PID limit
- The most useful validated scenarios right now are:
  - `rpc-baseline`
  - `transfer-sweep`
  - `contract-deploy`
  - `contract-vote-scaling`
  - `contract-tally-scaling`
  - `multi-network-resources`
- `contract-vote-scaling` is now fixed and can be used to assess vote throughput, gas and latency
- The multi-network benchmark now uses a dynamic `70%`-of-free-memory guardrail instead of a fixed tiny sample
- For rough capacity planning on this host, one constrained 5-node network is around `2.5 GiB` RAM and multi-network growth is roughly linear in this safe profile

## Suggested Next Focus

1. Extract the final `4-network` totals from the capped rerun into a compact comparison table.
2. Add a disk/log growth section to the report, since block I/O is already being sampled.
3. Decide which 3 benchmarks become the “official” ones for urgent day-to-day capacity tracking.

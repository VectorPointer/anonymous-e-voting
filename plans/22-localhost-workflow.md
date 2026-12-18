# P22-LOCALHOST-WORKFLOW — Product-grade local workflow runner

| Field | Value |
|---|---|
| Type | DevEx / QA / release confidence |
| Scope | Localhost end-to-end workflow, scenario fixtures, `pti demo localhost` command tree |
| Status | Proposed |
| Priority | P0 before internet rehearsal |

## Objective

Give any developer one command that exercises the complete election lifecycle on
localhost — the exact same `pti ops` and `pti dev` commands that production uses,
driven by a locally-generated config instead of a production one.

The runner is a thin orchestrator. It generates config, calls `pti` commands in
sequence, and records a manifest. It never contains domain logic.

## Relationship to P02 — this is critical

P02 establishes the rule: **the public operational API is `pti`. Bash is an
implementation detail in transition.**

P22 is the test bed for that transition. Each step in `pti demo localhost run`
calls a `pti ops` or `pti dev` subcommand defined in P02 — the same binary that
production operators use — but with a locally-generated `--config` path instead
of a production one.

**While a P02 command does not yet exist**, its corresponding localhost step falls
back to the existing `.sh` script and is marked `@sh-fallback` in the step file.
When the P02 command lands, the step removes the fallback and the `.sh` file is
deleted. No `.sh` file is a permanent dependency of P22.

Step → P02 command → current fallback:

| Step | Target `pti` command (P02) | Fallback `.sh` |
|------|---------------------------|----------------|
| `start-services` | `pti dev start Backend Relayer TrusteeRouter` | `scripts/dev.sh` |
| `create-election` | `pti ops blockchain prepare-election` | Backend API `curl` call |
| `dkg` | `pti ops ceremonies start-dkg` | `DevOps/Ceremonies/localhost-dkg.sh` |
| `deploy-chain` | `pti ops blockchain start-election` | `DevOps/Blockchain-VPN/localhost-vote-stack.sh` |
| `cast-vote` | Backend API call (no CLI command planned) | Backend API `curl` call |
| `close-election` | `pti ops blockchain stop-election` | Backend API `curl` call |
| `tally` | `pti ops ceremonies open-tally` | `DevOps/Ceremonies/localhost-tally.sh` |
| `archive` | `pti ops blockchain archive-election` | `DevOps/Ceremonies/localhost-tally.sh` (output collection) |

The goal is for the migration table to be empty: every step calls a `pti` command,
no `.sh` file remains. P22 is the mechanism that keeps this honest.

## Product Principle

One CLI, one command tree, behavior determined by config and mode — not by
separate dev scripts. This is the same shape as Vercel CLI, Stripe CLI, or the
Heroku toolbelt: `vercel dev` does not call different code than `vercel deploy`;
it calls the same functions with a local config injected.

For PTI:
- `pti demo localhost run` = local config generated + `pti ops ...` commands
  executed in sequence.
- `pti ops ceremonies start-dkg --config production.env` = same binary, same
  command, different config.

## Final Developer Experience

Fresh machine smoke check:

```bash
npm run pti -- doctor
npm run setup
npm run pti -- demo localhost doctor
```

Full happy-path demo:

```bash
npm run pti -- demo localhost run --scenario happy-path
```

Step-by-step mode for debugging or partial resume:

```bash
npm run pti -- demo localhost prepare --scenario happy-path
npm run pti -- demo localhost start-services --run-id <id>
npm run pti -- demo localhost create-election --run-id <id>
npm run pti -- demo localhost dkg --run-id <id>
npm run pti -- demo localhost deploy-chain --run-id <id>
npm run pti -- demo localhost cast-vote --run-id <id>
npm run pti -- demo localhost close-election --run-id <id>
npm run pti -- demo localhost tally --run-id <id>
npm run pti -- demo localhost archive --run-id <id>
```

Status and cleanup:

```bash
npm run pti -- demo localhost status --run-id <id>
npm run pti -- demo localhost clean --run-id <id> --yes
```

## Non-Goals

- Do not make localhost behavior available in `production-isego` or
  `external-operator` mode.
- Do not replace P14/P17 internet runbooks.
- Do not require real WireGuard for the default local workflow.
- Do not duplicate Backend, Relayer, Besu, DKG, or Tally domain logic inside
  the runner. Every step calls an existing command; it never reimplements one.
- Do not introduce a framework or large CLI dependency.
- Do not build `wireguard-artifacts` or `wireguard-local` modes. Those are
  future scope and are not required for the P22 smoke test.

## Architecture

```text
pti demo localhost <command> --run-id <id>
  │
  ├─ commands/         one file per top-level command (prepare, run, status, clean, doctor)
  │
  ├─ lib/
  │    scenario.mjs    load + validate scenario JSON, no side effects
  │    manifest.mjs    read/write .local/demo/<id>/run-manifest.json
  │    config-gen.mjs  generate local env files from scenario, no domain logic
  │    step-runner.mjs iterate steps, record results, stop on first failure
  │    supervisor.mjs  spawn/stop services, track PIDs in manifest
  │
  └─ steps/            one file per workflow step (implements StepModule interface)
       start-services.mjs
       create-election.mjs
       dkg.mjs
       deploy-chain.mjs
       cast-vote.mjs
       close-election.mjs
       tally.mjs
       archive.mjs
```

`step-runner.mjs` iterates the step list and does not know step internals. Adding
a new step requires only adding a new file in `steps/` and registering it in the
`run.mjs` command — nothing else changes.

## Dispatcher Design

`pti.mjs` uses a flat `TOOLS` map today. Namespaced subcommands require a
recursive dispatch convention. The rule is:

- Any entry in a `TOOLS` map whose value is `{ namespace: true, file }` causes
  the dispatcher to resolve `file` relative to its own directory and forward the
  remaining `argv` to it, unchanged.
- Leaf entries map directly to a `.mjs` file. The target file receives `argv`
  starting after its own name.

Concrete chain for `pti demo localhost prepare --scenario happy-path`:

```
pti.mjs
  TOOLS['demo'] = { namespace: true, file: 'demo/index.mjs' }
  → forwards ['localhost', 'prepare', '--scenario', 'happy-path']

demo/index.mjs
  TOOLS['localhost'] = { namespace: true, file: 'localhost/index.mjs' }
  → forwards ['prepare', '--scenario', 'happy-path']

localhost/index.mjs
  COMMANDS['prepare'] = 'commands/prepare.mjs'
  → spawns commands/prepare.mjs with ['--scenario', 'happy-path']
```

`pti.mjs` changes: add `demo` entry to `TOOLS`. No other existing key changes.

## File Structure

All new files live under `scripts/pti/`. Nothing else moves.

```text
scripts/pti/
  pti.mjs                          ← existing; add 'demo' namespace entry
  demo/
    index.mjs                      ← 'demo' dispatcher
    localhost/
      index.mjs                    ← 'localhost' dispatcher
      commands/
        doctor.mjs                 ← localhost prerequisite checks
        prepare.mjs                ← create run dir + generate config
        run.mjs                    ← execute all steps in order
        status.mjs                 ← read manifest + report health
        clean.mjs                  ← stop services + remove run dir
      lib/
        scenario.mjs
        manifest.mjs
        config-gen.mjs
        step-runner.mjs
        supervisor.mjs
      steps/
        start-services.mjs
        create-election.mjs
        dkg.mjs
        deploy-chain.mjs
        cast-vote.mjs
        close-election.mjs
        tally.mjs
        archive.mjs

config/scenarios/localhost/
  happy-path.json
  tally-only.json
  relayer-restart.json
```

## Step Module Interface

Every file in `steps/` must export exactly:

```js
// Required
export const meta = {
  name: 'dkg',                          // matches the CLI step argument
  description: 'Run DKG ceremony for all trustees',
  requires: ['election-id'],            // manifest keys that must exist before run
}

// Required. Called before run() by step-runner. No side effects. Returns fast.
export async function check(ctx) {
  // Returns { ok: boolean, reason?: string }
}

// Required. Throws on failure. Must record result in manifest before returning.
// @sh-fallback annotation: remove when the pti ops command replaces the .sh call.
export async function run(argv, ctx) {
  // ctx = { runDir, scenario, manifest, log, runId }
}
```

`step-runner.mjs` calls `check()` for all steps before starting any `run()`. If
any check fails, the runner prints all failures and exits without side effects.
Exit code `EXIT.VALIDATION` (3) on check failure; `EXIT.APPLY_ERROR` (5) on step
`run()` failure.

## Context Object

```js
{
  runId: string,                  // e.g. "20260507-143021-abc4"
  runDir: string,                 // absolute path to .local/demo/<runId>/
  scenario: ScenarioConfig,       // parsed + validated scenario JSON
  manifest: ManifestHandle,       // { read(), record(patch), path }
  log: LogHandle,                 // { info(), warn(), error() } scoped to step
}
```

## Scenario Files

`happy-path.json` includes only non-secret fixtures:

```json
{
  "name": "happy-path",
  "mode": "development-local",
  "trustees": ["empresa", "auditoria", "isego"],
  "threshold": 2,
  "census": "CA/test/example-census.csv",
  "vote": {
    "voter": "demo-voter-1",
    "option": 0
  }
}
```

Secrets are generated per run by `config-gen.mjs` using `openssl rand`. They
are written only to `.local/demo/<run-id>/` and are never committed.

Schema validation in `scenario.mjs` rejects:
- unknown fields
- `threshold` greater than `trustees.length`
- missing `census` path
- `mode` other than `development-local`

## Runtime Layout

Every run is isolated:

```text
.local/demo/<run-id>/
  config/development.env      ← generated by prepare, consumed via --config
  env/Backend.env             ← service-specific overlays
  env/Relayer.env
  state/                      ← per-service state (Besu data dir, etc.)
  logs/                       ← one file per step/service
  artifacts/                  ← DKG keys, tally output, archive
  run-manifest.json
```

Run manifest schema (secret values are redacted):

```json
{
  "runId": "20260507-143021-abc4",
  "cliVersion": "0.4.1",
  "gitCommit": "a782a46",
  "scenario": "happy-path",
  "startedAt": "2026-05-07T14:30:21Z",
  "finishedAt": null,
  "result": "in-progress",
  "networkMode": "loopback-simulated",
  "ipAuthBypassed": false,
  "electionIds": {},
  "servicePorts": {},
  "pids": {},
  "steps": [],
  "artifacts": {}
}
```

`steps` is appended after each step finishes:

```json
{ "name": "dkg", "result": "ok", "startedAt": "...", "durationMs": 4200, "logFile": "logs/dkg.log" }
```

On failure:

```json
{ "name": "dkg", "result": "failed", "error": "...", "resumeCommand": "npm run pti -- demo localhost dkg --run-id 20260507-143021-abc4" }
```

## Local Network Model

Default: `loopback-simulated`.

- No real WireGuard interface is created.
- Loopback alias detection is delegated to the underlying step command (the `.sh`
  script or the `pti ops` command). The runner does not re-implement it.
- If `RELAY_DEV_SKIP_IP_AUTH=1` is set by the underlying command, the runner
  records `ipAuthBypassed: true` in the manifest.

> `wireguard-artifacts` and `wireguard-local` modes are **out of scope for P22**.

## Command Behavior

### `doctor`

No side effects. Checks:
- Node/npm version matches `.nvmrc`
- Docker daemon reachable
- Required CLIs present: `jq`, `curl`, `openssl`
- All workspace modules installed
- Scenario file parses and validates
- Ports required by `happy-path` are free

### `prepare`

Creates the run directory. Generates config from scenario. Writes initial
manifest. Does not start any service.

Prints the `run-id` to stdout on success so callers can capture it:

```bash
RUN_ID=$(npm run pti -- demo localhost prepare --scenario happy-path --json | jq -r .runId)
```

### `run`

1. Calls `prepare` internally if `--run-id` is not provided.
2. Calls `check()` on every step. Aborts if any check fails.
3. Iterates steps in order. Stops on first failure.
4. Prints failing step name, log file path, and exact resume command.
5. Exit code: `EXIT.OK` (0) on full success, `EXIT.APPLY_ERROR` (5) on step failure.

### `status`

Reads the manifest. Reports step results, service PIDs (alive/dead), and artifact
presence. No side effects.

### `clean`

Requires `--run-id` and `--yes`. Stops any PID recorded in the manifest that is
still alive. Then removes `.local/demo/<run-id>/` only. Will not remove any path
outside `.local/demo/`.

## Required Refactors

All small and focused.

1. Add `demo` namespace entry to `pti.mjs` TOOLS map.
2. Create `demo/index.mjs` and `demo/localhost/index.mjs` dispatchers.
3. Convert existing localhost `.sh` operator output to English. Do not rename or
   move the files — the runner calls them as subprocesses at their current paths.
4. Ensure each `.sh` script accepts its inputs via explicit flags or environment
   variables (no positional-only args). The runner will inject environment from
   the generated config file, not source it.
5. Add scenario fixtures and `scenario.mjs` validator.
6. Add `manifest.mjs` and the run directory layout.
7. Add `supervisor.mjs` — wraps the current `scripts/dev.sh` interface until
   `pti dev` (P02) replaces it.

## Safety Rules

- Runner refuses to execute unless `PTI_MODE=development-local`.
- Runner refuses `--config` paths outside `.local/demo/<run-id>/` unless
  `--allow-external-config` is explicitly passed.
- Runner never writes to production paths such as `/srv/pti`.
- `clean` only deletes paths under `.local/demo/`.
- Any IP-auth bypass is explicit in the environment passed to subprocess commands
  and is recorded in the manifest.
- No localhost default is sourced by production scripts.

## Definition of Done

- `npm run pti -- demo localhost run --scenario happy-path` completes on a clean
  dev machine after `npm run setup`.
- The workflow starts services, creates an election, loads census, completes DKG,
  deploys local Besu contract, registers Relayer, casts one vote, closes election,
  tallies, and archives artifacts.
- Running twice produces separate run directories with no state collision.
- `clean --run-id <id> --yes` removes only that run directory.
- `tooling:check` confirms localhost scripts remain dev-only allowlisted.
- Frontend and Blockchain typechecks pass.
- Every step that has a corresponding P02 command calls it; steps still on `.sh`
  are marked `@sh-fallback` and tracked in this table (see Relationship to P02).
- The internet runbooks are unchanged except for a link to this local rehearsal.

## Implementation Order

1. Add namespace dispatcher pattern to `pti.mjs`; create `demo/index.mjs` and
   `demo/localhost/index.mjs` with empty command stubs.
2. Implement `scenario.mjs` validator and `happy-path.json` fixture.
3. Implement `manifest.mjs` and the run directory layout.
4. Implement `prepare` and `clean` commands (no services, no `.sh` calls yet).
5. Implement `start-services` and `status` using `scripts/dev.sh` (supervisor).
6. Implement each domain step as a `@sh-fallback` stub calling the existing `.sh`.
7. Implement `run` command: wires `step-runner.mjs` through all steps in order.
8. Implement `doctor` command for localhost prerequisites.
9. Add CI smoke: `doctor` + scenario validation, no long-lived services.
10. Migrate each step from `@sh-fallback` to its P02 command as those commands
    land; delete the replaced `.sh` file when its last caller is gone.

## Acceptance Commands

```bash
npm run pti -- demo localhost doctor
npm run pti -- demo localhost run --scenario happy-path
npm run pti -- demo localhost status --run-id <id>
npm run pti -- demo localhost clean --run-id <id> --yes
npm run tooling:check
npm --prefix Frontend run check
npm --prefix Blockchain run check
```

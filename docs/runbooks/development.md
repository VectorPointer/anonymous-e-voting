# Local Development Runbook

This runbook covers a clean local development setup.

## Requirements

- Node.js matching each module `.nvmrc`.
- npm bundled with Node.js.
- Git.
- Docker Engine for PostgreSQL and local Besu flows.
- `jq`, `curl`, `openssl`, `sha256sum`.
- Optional: WireGuard tools for non-local VPN tests.

## Bootstrap Workspace

On a fresh Debian/Ubuntu host, preview the optional OS bootstrap first:

```bash
scripts/bootstrap-host.sh --dry-run
```

Review the printed plan and, if correct, apply it:

```bash
scripts/bootstrap-host.sh --yes
```

The bootstrap installs OS packages via `apt-get`. Base packages are always included;
Docker, WireGuard, Node.js and Rust/Circuit-ZK tooling can be excluded with
`--skip-docker`, `--skip-wireguard`, `--skip-node` and `--skip-rust`. Node.js is
installed from NodeSource's official apt repository when the local `node`/`npm`
do not match `.nvmrc`. Rust is installed with `rustup` only when `rustup`/`cargo`
are missing; the script then ensures the WASM target, `clippy`, `wasm-pack` and
`wasm-bindgen-cli` required by `Circuit-ZK`.

When Docker is included, the bootstrap also enables and starts the Docker service
on systemd hosts and adds the current non-root user to the `docker` group. If the
group membership changes, open a new login shell before continuing. It also
preloads the development runtime image `postgres:17-alpine`. The required
postconditions are:

```bash
docker info
docker image inspect postgres:17-alpine
```

From a fresh clone, run the diagnostic first and then install every module
included in the workspace setup, including shared UI dependencies:

```bash
npm run pti -- doctor
npm run setup:smoke
npm run setup
```

`npm run setup` is the single entry point — it runs `npm install` at workspace
root (which creates all workspace symlinks) and then each module's setup script
(env files, data directories, toolchain checks). No separate `npm install` step
is needed.

For CI or a quick machine smoke check without installing dependencies, use the
same root setup entry point in smoke mode:

```bash
npm run setup:smoke
```

## Configure

Create an explicit local operational config file from the versioned example:

```bash
mkdir -p .local
cp config/examples/development.local.env.example .local/development.env
```

Edit every `/absolute/path/to/PTI-Project` value in `.local/development.env` before running scripts.

Validate before starting anything:

```bash
npm run pti -- config-validate --config ./.local/development.env
```

The operational config is not a service runtime `.env`. It drives `pti --config`
and points commands at local state, logs and service env files. Service `.env`
files remain per-module because they are the runtime contract for each process.

Use the dev convenience script to copy all service `.env.example` files at once:

```bash
scripts/populate-env.sh --dry-run   # review first
scripts/populate-env.sh --yes
```

Then fill any secrets that the examples leave blank. Real `.env` files stay
untracked under the existing `.gitignore` rules.

## Start Services

```bash
npm run pti -- dev start all
```

Useful targeted commands:

```bash
npm run pti -- dev status all
npm run pti -- dev logs backend
npm run pti -- dev restart relayer
```

## Local Besu Vote Stack

Use the local-only `pti` command after Backend has an election with a public bundle:

```bash
npm run pti -- ops blockchain start-election \
  --config ./.local/development.env \
  --portal-election-id <uuid>
```

Manual use should always go through `pti`.

## Stop And Clean

Stop services:

```bash
npm run pti -- dev stop all
```

Destructive cleanup requires explicit confirmation:

```bash
npm run pti -- dev clean --config ./.local/development.env --yes
```

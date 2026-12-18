# ISEGO Operations Runbook

This runbook covers the P22.1 internet path without Kubernetes.

## Configure Host

Install host prerequisites before running operational scripts:

- Node.js matching `.nvmrc` and bundled npm.
- Docker Engine and Docker Compose v2.
- `jq`, `curl`, `openssl`, `sha256sum`, WireGuard tools.

Run the local diagnostic after cloning the repository:

```bash
npm run pti -- doctor --mode production-isego
```

Create an explicit operations config:

```bash
mkdir -p ops
cp config/examples/ops.isego.env.example ops/isego.env
```

Replace every placeholder in `ops/isego.env`. Keep secret service env files at the explicit paths configured by `BACKEND_ENV_FILE` and `TRUSTEE_ROUTER_ENV_FILE`.

Validate the config before any operation:

```bash
npm run pti -- config-validate --config ./ops/isego.env
```

## Initialize ISEGO

```bash
npm run pti -- ops blockchain init-network \
  --config ./ops/isego.env \
  --confirm-cluster <cluster-token>
```

Send only the generated signing public key to external operators. Never send private keys.

## WireGuard

After collecting external `node-registration.json` files:

```bash
npm run pti -- ops network wireguard generate \
  --config ./ops/isego.env \
  --out ./wg-configs

npm run pti -- ops network wireguard verify \
  --config ./ops/isego.env
```

Install each `wg0-*.conf` on its owner host and verify `sudo wg show` plus peer pings.

## Prepare Election

```bash
npm run pti -- ops blockchain prepare-election \
  --config ./ops/isego.env \
  --confirm-election-id <election-id> \
  --election-id <election-id> \
  --chain-id <chain-id> \
  --empresa-reg ./registrations/empresa-node-registration.json \
  --auditora-reg ./registrations/auditora-node-registration.json
```

Send each signed activation bundle to the matching external operator.

## Start Network

```bash
npm run pti -- ops blockchain start-election \
  --config ./ops/isego.env \
  --confirm-election-id <election-id> \
  --election-id <election-id>
```

Check health:

```bash
npm run pti -- ops blockchain check-election \
  --config ./ops/isego.env \
  --election-id <election-id>
```

## Register Relayer

```bash
npm run pti -- ops blockchain register-relayer-chain \
  --config ./ops/isego.env \
  --confirm-election-id <election-id> \
  --chain-ref <chain-ref> \
  --tier premium \
  --chain-id <chain-id> \
  --rpc-url https://besu-rpc.example.com \
  --relayer-key-ref env:RELAYER_KEY_<ELECTION>
```

## DKG

```bash
npm run pti -- ops ceremonies start-dkg \
  --config ./ops/isego.env \
  --confirm-election-id <portal-election-uuid> \
  --portal-election-id <portal-election-uuid> \
  --backend-base-url https://backend.example.com \
  --public-host relay.example.com \
  --trustee-ips <empresa-ip>,<auditoria-ip>,127.0.0.1
```

## Tally

When the portal closes voting and Backend transitions the election to `TALLYING`,
close on-chain writes and drain the Relayer before starting tally:

```bash
npm run pti -- ops blockchain close-election-chain \
  --config ./ops/isego.env \
  --confirm-election-id <portal-election-uuid>
```

```bash
npm run pti -- ops ceremonies open-tally \
  --config ./ops/isego.env \
  --confirm-election-id <portal-election-uuid> \
  --portal-election-id <portal-election-uuid> \
  --backend-base-url https://backend.example.com \
  --router-public-host router.example.com \
  --trustee-ips <empresa-ip>,<auditoria-ip>,127.0.0.1 \
  --chain-ref <chain-ref> \
  --rpc-url https://besu-rpc.example.com
```

## Finalize Chain And Archive Audit Artifacts

After tally results are imported and Backend is `CLOSED`, finalize the chain. This
archives final evidence and stops ISEGO Besu containers; RPC is no longer needed
after this point.

```bash
npm run pti -- ops blockchain finalize-election-chain \
  --config ./ops/isego.env \
  --confirm-election-id <portal-election-uuid>
```

Only purge local chaindata after the archive tarball has been verified and the
retention policy allows it:

```bash
npm run pti -- ops blockchain purge-election \
  --config ./ops/isego.env \
  --confirm-election-id <portal-election-uuid> \
  --retention-policy archive-before-purge
```

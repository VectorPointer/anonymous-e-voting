# External Operator Runbook

This runbook covers company and auditor hosts for P22.1.

## Configure Host

Install host prerequisites before running external scripts:

- Node.js matching `.nvmrc` and bundled npm.
- Docker Engine and Docker Compose v2.
- `jq`, `curl`, `openssl`, `sha256sum`, WireGuard tools.

Run the local diagnostic after cloning the repository:

```bash
npm run pti -- doctor --mode external-operator
```

Company:

```bash
mkdir -p external
cp config/examples/external.company.env.example external/company.env
```

Auditor:

```bash
mkdir -p external
cp config/examples/external.auditor.env.example external/auditor.env
```

Replace placeholders before running any command. Do not commit real `external/*.env` files.

Validate the selected config before bootstrap:

```bash
npm run pti -- config-validate --config ./external/company.env
```

Auditor hosts use `./external/auditor.env` in the same validation command.

## Bootstrap Node

Run the command matching your role:

```bash
npm run pti -- ops blockchain bootstrap-node --config ./external/company.env
```

```bash
npm run pti -- ops blockchain bootstrap-node --config ./external/auditor.env
```

Send only the generated `node-registration.json` to ISEGO over a secure channel.

## Install WireGuard

ISEGO sends a `wg0-<role>.conf` file. Install it on the destination host:

```bash
sudo cp wg0-empresa.conf /etc/wireguard/wg0.conf
sudo wg-quick up wg0
sudo systemctl enable wg-quick@wg0
sudo wg show
```

Use `wg0-auditora.conf` on the auditor host.

## Start Election Node

After receiving the signed election bundle and ISEGO signing public key:

```bash
npm run pti -- ops blockchain start-election \
  --config ./external/company.env \
  --election-id <election-id> \
  --bundle ./bundle-empresa-<election-id>.tar.gz \
  --signing-pub ./signing-pub.pem
```

Auditor hosts use `./external/auditor.env` and the auditor bundle.

## Join DKG

Use the invitation command from ISEGO and keep `--config` explicit:

```bash
npm run pti -- ops ceremonies join-dkg \
  --config ./external/company.env \
  --portal-election-id <uuid> \
  --protocol-election-id <0x...> \
  --ceremony-id <id> \
  --trustee-id empresa \
  --trustee-index <n> \
  --threshold <n> \
  --trustee-count <n> \
  --relay-url wss://relay.example.com:8080
```

## Join Tally

```bash
npm run pti -- ops ceremonies join-tally \
  --config ./external/company.env \
  --portal-election-id <uuid> \
  --tally-id <id> \
  --trustee-id empresa \
  --backend-base-url https://backend.example.com \
  --router-url wss://router.example.com:8090
```

## Stop And Archive

ISEGO coordinates final chain closure. External operators stop and archive their
local validator only after ISEGO confirms the tally is complete and no further
RPC/consensus participation is required.

```bash
npm run pti -- ops blockchain stop-election \
  --config ./external/company.env \
  --election-id <election-id>
```

```bash
npm run pti -- ops blockchain archive-election \
  --config ./external/company.env \
  --election-id <election-id>
```

Send the audit archive to ISEGO if requested. It does not include private keys.

# Ceremonies — DKG and Tally orchestration

All ceremony operations are invoked via `pti ops ceremonies`. Operators never
call the scripts under this directory directly.

The two ceremonies run per election:

1. **DKG (Distributed Key Generation)** — produces `tallyPublicKey` and the
   per-trustee secret shares. Runs once, before voting opens.
2. **Tally (Threshold Decryption)** — opens once voting closes; combines
   partial decryptions into the final result and publishes it to the Backend.

The two ceremonies share the same operational shape: ISEGO hosts the
relay (DKG) or router (Tally), and external trustees connect OUT to it
over WebSocket. Trustees never accept inbound connections.

## Layout

```
Ceremonies/
├── common/
│   └── lib.sh                # Logging, validation, secure URL checks,
│                             # backend / router HTTP helpers. Sourced by
│                             # legacy scripts during P23 transition.
├── isego/
│   ├── start-dkg.sh          # ISEGO: relay + isego trustee (DKG).
│   └── open-tally.sh         # ISEGO: open tally session at TrusteeRouter +
│                             #         isego trustee (Tally).
├── external/
│   ├── join-dkg.sh           # External trustee: join DKG ceremony.
│   └── join-tally.sh         # External trustee: join Tally ceremony.
├── run-dkg.sh                # Dev wrapper: every role on this host (DKG).
├── run-tally.sh              # Dev wrapper: every role on this host (Tally).
├── TrusteeRouter/            # Long-lived ceremony router (tally + DKG relay).
└── Trustees/                 # Trustee process implementations.
```

## pti commands

```bash
pti ops ceremonies start-dkg           --config <env> --confirm-election-id <portalElectionId>
pti ops ceremonies open-tally          --config <env> --confirm-election-id <portalElectionId>
pti ops ceremonies join-dkg            --config <env>
pti ops ceremonies join-tally          --config <env>
pti ops ceremonies import-dkg-artifact --config <env> --file <path>
```

All commands support `--dry-run` (prints the Plan, no side effects) and write
an audit log entry on completion.

## Roles

| Role               | DKG command                       | Tally command                     |
| ------------------ | --------------------------------- | --------------------------------- |
| ISEGO operator     | `pti ops ceremonies start-dkg`    | `pti ops ceremonies open-tally`   |
| External trustee   | `pti ops ceremonies join-dkg`     | `pti ops ceremonies join-tally`   |

## How operators discover the right command

The ISEGO scripts print, for each external trustee, the **exact**
`external/join-*.sh` invocation that trustee must run, with the
right `--trustee-id`, `--trustee-index`, `--relay-url`, etc. The
operator copies that block out-of-band (signed email, ticket, secure
chat) to the trustee operator. No trustee should hand-type ceremony
parameters.

For Tally specifically, external trustees only need `--portal-election-id`,
`--tally-id`, `--trustee-id`, `--backend-base-url` and `--router-url`:
the rest is fetched from the Backend, which already holds the imported
DKG artifact at this point.

## Internet flow — DKG

1. **ISEGO**, on the host that runs the Backend / Besu RPC stack:

   ```
   pti ops ceremonies start-dkg \
       --config config/production-isego.env \
       --confirm-election-id <portalElectionId>
   ```

   This boots the DKG relay and the local `isego` trustee. It prints
   `join-dkg` blocks for `empresa` and `auditoria`.

2. **Each external trustee** (on their own host):

   ```
   pti ops ceremonies join-dkg \
       --config config/external-operator.env
   ```

3. When all trustees finish, the `isego` process auto-imports the
   public artifact to the Backend using `DKG_IMPORT_API_KEY`.

## Service lifecycles

| Component        | Lifecycle (production)                                      | Lifecycle (localhost dev)                    |
| ---------------- | ----------------------------------------------------------- | -------------------------------------------- |
| DKG relay        | Ephemeral — spawned per election, exits when DKG completes. | Same.                                        |
| TrusteeRouter    | **Long-lived** systemd / container service on ISEGO infra. | Auto-started by `run-tally.sh`, stopped on exit. |
| Trustee CLIs     | On-demand — connect when DKG / Tally is open, exit cleanly. | Same. |

Trustees never have to stay online between DKG and Tally.

## Internet flow — Tally

Pre-requisite: the long-lived `TrusteeRouter` is running on ISEGO infra
(see `TrusteeRouter/README.md`). Typical operation is a systemd unit:

```
[Service]
WorkingDirectory=/opt/pti/Ceremonies/TrusteeRouter
EnvironmentFile=/opt/pti/Ceremonies/TrusteeRouter/.env
ExecStart=/usr/bin/npm --silent start
Restart=always
```

`pti ops ceremonies open-tally` only **opens a session** against that
router; it never starts or stops it.

1. **Election admin** closes voting from the portal (`VOTING -> TALLYING`).

2. **ISEGO**:

   ```
   pti ops ceremonies open-tally \
       --config config/production-isego.env \
       --confirm-election-id <portalElectionId>
   ```

3. **Each external trustee**:

   ```
   pti ops ceremonies join-tally \
       --config config/external-operator.env
   ```

4. When the threshold of partial decryptions is reached, the router
   combines them and pushes the result to the Backend via
   `import-tally-result`.

## Production deployment checklist (ISEGO operator)

Before running operations against an internet-facing election:

1. **TLS terminator in front of the relay (DKG) and router (Tally).**
   Both bind plain TCP on `0.0.0.0`. Put NGINX / Caddy / Cloud Run /
   ALB in front. Source-IP authentication uses the socket's peer address:
   * **TrusteeRouter (Tally)** supports `X-Forwarded-For`: set
     `ROUTER_TRUST_PROXY_HOPS=<n>`. See `TrusteeRouter/src/app.ts`.
   * **DKG relay** does NOT trust forwarded headers. Use L4 pass-through.
2. **Admin port 5001 of the TrusteeRouter stays on loopback** or a
   private VPC subnet. Never reachable from the public internet.
3. **`DKG_IMPORT_API_KEY`** and **`ROUTER_ADMIN_API_KEY`** are present on
   the ISEGO host only. They never travel to external trustees.
4. **Pre-share trustee source IPs** via `PTI_TRUSTEE_IPS` (comma-separated).
   ISEGO itself uses `127.0.0.1` because the local trustee runs on the same host.
5. **`CEREMONIES_INSECURE` must not be set** in production modes.
   `https://` and `wss://` are enforced automatically.

## Security model

* **Trustees connect OUT only.** Relay/router sees the source IP and
  matches it against `allowedIps` in the ceremony config.
* **Plain `http://` and `ws://` are rejected in production.**
* **Admin endpoints are bearer-token protected.**
* **`CHECKPOINT_PASSPHRASE` is mandatory** in `production-isego` and
  `external-operator` modes (P09). Config validation fails without it.
* **Local secrets** live exclusively under each trustee's `TRUSTEES_DATA_DIR`.

## Local development

```
# Run every DKG role on this host
pti ops ceremonies start-dkg --config config/development-local.env --confirm-election-id <uuid>

# Run every Tally role on this host (close election from portal first)
pti ops ceremonies open-tally --config config/development-local.env --confirm-election-id <uuid>
```

## Required configuration

| Variable / file                             | Used by                       | Purpose                                          |
| ------------------------------------------- | ----------------------------- | ------------------------------------------------ |
| `Backend/.env: DKG_IMPORT_API_KEY`          | ISEGO start-dkg               | Auth for backend `/import-dkg-artifact`.         |
| `TrusteeRouter/.env: ROUTER_ADMIN_API_KEY`  | ISEGO open-tally              | Bearer token for router admin endpoints.         |
| `BESU_BASE_DATA_DIR/deployments/<id>.json`  | ISEGO open-tally              | Voting contract address and chainId per election. |
| `CHAIN_REF`, `RPC_URL`                      | ISEGO open-tally              | Per-election chain identity and read RPC.        |
| `CHECKPOINT_PASSPHRASE`                     | All trustees (non-dev)        | Mandatory encryption of trustee state (P09).     |

## Related operations

* **Besu / WireGuard** — see `Blockchain/Blockchain-VPN/README.md`.

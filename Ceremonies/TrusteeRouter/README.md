# TrusteeRouter

ISEGO-hosted router for **multipartite protocol participants** (P24).
Current scope: DKG relay and Tally ceremony. Extensible to future P09 MPC
ceremony participants without renaming or restructuring.

Trustees connect **out** over a WebSocket; the router multiplexes envelopes
and reads the aggregated ciphertexts from Besu before broadcasting
`TALLY_START`, then combines partial decryptions and publishes the final
result to the backend.

## Scope

The router is named `TrusteeRouter` because it routes any participant in a
multipartite cryptographic protocol — not only tally trustees:

| Protocol        | Role routed                         | Status     |
| --------------- | ----------------------------------- | ---------- |
| DKG relay       | Trustees generating key shares      | Active     |
| Tally           | Trustees computing partial decrypts | Active     |
| MPC circuit (P09) | Ceremony participants for ZK circuit | Planned  |

Adding a new protocol means adding a new session type and handler; the
core routing and identity-binding infrastructure does not change.

The router never sees `sk_tally` and never reconstructs it: combination is
performed by `crypto-core` directly on the partials and Lagrange
coefficients (SPEC §3.11).

## Surfaces

| Surface     | Default            | Purpose                                         |
| ----------- | ------------------ | ----------------------------------------------- |
| HTTP        | `:5001`            | Admin (`/api/v1/tally`) + `/health`             |
| WebSocket   | `:8080`            | Trustee participation in active ceremonies      |
| Chain RPC   | per tally session   | Read aggregated ciphertexts                     |
| Backend     | configurable       | Push final tally result via `import-tally-result` |

Trustees never accept inbound connections — they connect **out** to the
WebSocket port.

## HTTP API

| Method   | Path                       | Auth          | Purpose                                  |
| -------- | -------------------------- | ------------- | ---------------------------------------- |
| `GET`    | `/health`                  | public        | Liveness probe                           |
| `POST`   | `/api/v1/tally`            | Bearer admin  | Create a tally ceremony session          |
| `GET`    | `/api/v1/tally/:tallyId`   | public        | Read ceremony snapshot + result          |
| `DELETE` | `/api/v1/tally/:tallyId`   | Bearer admin  | Unregister a terminal ceremony           |

Admin endpoints expect `Authorization: Bearer <ROUTER_ADMIN_API_KEY>`.
The comparison is constant-time. In development you can disable auth with
`ROUTER_REQUIRE_ADMIN_AUTH=false`; production deployments must keep it on.

## Internet deployment checklist

The router is designed to be reachable over the open internet. To deploy
safely:

1. **Terminate TLS at a reverse proxy** (e.g. nginx, Caddy, Cloud Run) and
   forward traffic to the router. Both HTTP and WebSocket traffic must be
   forwarded with `X-Forwarded-For` preserved.
2. **Set `ROUTER_TRUST_PROXY_HOPS`** to the number of trusted proxy hops
   in front of the router (typically `1`). Without this the router sees
   the proxy's IP and the trustee `allowedIps` check fails.
3. **Pass the election chain in each tally session** (`chainRef`, `chainId`,
   `rpcUrl`). The router has no global chain and does not infer one from env.
4. **Generate an admin API key** (`openssl rand -hex 32`) and put it in
   `ROUTER_ADMIN_API_KEY`. Hand it to the backend, not to trustees.
5. **Configure the backend integration** (`BACKEND_BASE_URL` + `DKG_IMPORT_API_KEY`).
   Both must be set together or the router refuses to boot.
6. **Restrict origins** with `ROUTER_WS_ALLOWED_ORIGINS` if you ever expose
   the WS endpoint to browser clients (trustee node clients don't send
   an `Origin` header and pass through).
7. **Keep `ROUTER_WS_HEARTBEAT_MS`** at its default (25 s) so NAT-stranded
   trustee sockets get reaped instead of holding their slot forever.

## Configuration

See `.env.example` for the full list. Required:

- `ROUTER_HTTP_PORT`, `ROUTER_WS_PORT`
- `ROUTER_ADMIN_API_KEY` (unless `ROUTER_REQUIRE_ADMIN_AUTH=false`)

Backend integration is optional; if unset, the router still completes
ceremonies and writes the result + public artifact to disk under
`ROUTER_DATA_DIR/tally/<tallyId>/`.

## Run

```
npm install
npm run check        # typecheck only
npm start            # production-style start
npm run dev          # auto-reload on file changes
```

## Wire format

All envelopes share the canonical relay shape defined in
`Shared/transport/relay-envelope.js`:

```json
{
  "sessionId": "tally-…",
  "round": 1,
  "messageId": "uuid-v4",
  "senderId": "trustee-id-or-router",
  "recipientId": null,
  "kind": "TALLY_START",
  "payload": {},
  "signature": null,
  "timestamp": "2026-04-28T00:00:00.000Z"
}
```

The router enforces `messageId` uniqueness per session (replay protection),
binds each socket to a single trustee identity at JOIN time, and rejects any
non-JOIN envelope whose `senderId` does not match that binding.

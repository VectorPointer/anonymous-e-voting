# Relayer

## Fuente de Verdad

El protocolo de voto lo fija `../docs/reference/voting-protocol.md`.

Este modulo publica votos canonicos en blockchain mediante un runtime multi-red. La identidad operacional de una red es `chainRef`; `chainId` solo es la proteccion EVM.

## Responsabilidad

El relayer:

- recibe `VoteSubmissionPayload` canonicos ya construidos por el cliente;
- valida estructura y normaliza hex;
- resuelve `electionId -> chainRef + chainId + electionAddress + vote-keys.bundle` desde un registry v2;
- verifica la prueba off-chain si hay `vote-keys.bundle`;
- encola una intencion durable en Postgres y responde sin tocar RPC lento;
- firma, emite, confirma y recupera transacciones desde workers por `chainRef`;
- devuelve un recibo firmado para consultar estado sin sesion.

El relayer no genera votos, no descifra votos, no recibe la opcion en claro y no opera un `provider` global.

## Registry V2

Ejemplo minimo:

```json
{
  "version": 2,
  "chains": [
    {
      "chainRef": "premium-local-001",
      "tier": "premium",
      "chainId": 1337,
      "rpcUrl": "http://127.10.0.1:8545",
      "relayerKeyRef": "env:LOCALHOST_RELAYER_PRIVATE_KEY"
    }
  ],
  "elections": [
    {
      "electionId": "0xabc",
      "chainRef": "premium-local-001",
      "electionAddress": "0x1111111111111111111111111111111111111111",
      "voteKeysBundlePath": "../Backend/public-artifacts/elections/<id>/crypto-core/vote-keys.bundle",
      "portalElectionId": "portal-abc"
    }
  ]
}
```

Reglas:

- `chainRef` es unico y estable.
- Cada eleccion apunta a una red existente.
- `premium` modela una red dedicada por eleccion.
- `free` permite varias elecciones en una red compartida.
- Las claves se referencian con `relayerKeyRef`; nunca se guardan en el registry.
- Las altas de elecciones se hacen con `scripts/relayer-registry.mjs upsert-election`, que actualiza una entrada sin reescribir el resto del registry.

## Variables De Entorno

| Nombre | Obligatoria | Descripcion |
|--------|-------------|-------------|
| `PORT` | no (`4001`) | Puerto HTTP |
| `DATABASE_URL` | si | Postgres de outbox, nonces y estado |
| `RELAYER_REGISTRY_PATH` | si | Ruta al registry v2 |
| `RELAYER_RECEIPT_SIGNING_KEY` | si | Clave HMAC de recibos |
| `LOCALHOST_RELAYER_PRIVATE_KEY` u otra `env:*` | segun registry | Clave interna referenciada por `relayerKeyRef` |

No existen `BESU_RPC_URL`, `BESU_CHAIN_ID` ni `RELAYER_PRIVATE_KEY` globales para el runtime final.

## API Publica

### `GET /health`

Proceso vivo. No comprueba dependencias.

### `GET /ready`

Proceso listo para recibir HTTP: Postgres responde y hay al menos una red registrada.

### `GET /api/chains/:chainRef/ready`

Readiness de una red concreta. Devuelve snapshot de health, signer y ping RPC.

### `GET /api/elections/:electionId/ready`

Readiness end-to-end de una eleccion: registry, bundle, RPC, contrato y balance del signer.

### `POST /api/votes`

Acepta el voto, lo valida, lo encola y devuelve `202 Accepted` con recibo firmado. No firma ni emite en el handler HTTP.

### `POST /api/vote-status`

Consulta anonima de estado mediante el recibo firmado.

### `GET /api/elections/:electionId/stats`

Lee `voteCount` del contrato resuelto por registry y `chainRef`.

## Flujo Interno

`CastVote`:

1. valida payload canonico;
2. devuelve recibo existente si ya hay `(electionId, nullifier)`;
3. resuelve eleccion con `chainRef`;
4. verifica ZK off-chain si hay bundle;
5. inserta la intencion con `chain_ref`, `chain_id`, `election_address` y `relayer_tx_id`;
6. devuelve recibo firmado.

`VoteOutboxWorker`:

1. itera redes registradas;
2. omite redes en backoff o `disabled`;
3. bloquea el siguiente `queued` por `chain_ref`;
4. preflight con `eth_call`;
5. reserva nonce por `(chainRef, chainId, signerAddress)`;
6. firma y persiste raw tx;
7. emite y pasa a `pending_confirmation`.

`ConfirmationWatcher` y `VoteRecoveryService` usan advisory locks por `chainRef` y nunca actualizan votos solo por `tx_hash`; todas las mutaciones estan scopeadas por red.

## Hot Reload

`SIGHUP` re-lee `.env`, reconfigura `RELAYER_REGISTRY_PATH`, refresca secretos `env:*` presentes en el registry y reconcilia runtimes:

- redes nuevas se crean;
- redes modificadas se reconstruyen;
- redes eliminadas sin trabajo activo se destruyen;
- redes eliminadas con trabajo activo quedan `disabled` para no perder trazabilidad.

## Desarrollo

Comandos utiles:

```bash
./setup.sh
./dev.sh start
./dev.sh check
npm run build
npm run check
npm test
```

El helper `../DevOps/Blockchain-VPN/localhost-vote-stack.sh` solo envuelve el flujo local: despliega en Besu localhost y llama a `scripts/relayer-registry.mjs upsert-election`. El registry real es global (`../.cache/relayer/registry.json` por defecto) y puede contener cualquier eleccion configurada.

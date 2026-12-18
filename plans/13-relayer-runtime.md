# P13-RELAYER-RUNTIME — Outbox transaccional, multi-cadena y hot reload

| Campo | Valor |
|---|---|
| Tipo | Runtime / fiabilidad / arquitectura |
| Alcance | Relayer, Backend (productor), contratos `BallotBox` |
| Estado | Final |
| Prioridad | P0 antes de operar elecciones reales |

## Objetivo

El Relayer entrega cada voto al `BallotBox` exactamente una vez por elección, en
la cadena correcta, sin perder votos ante reinicios, picos de carga ni cambios
operativos en caliente del registro de cadenas.

## Modelo

### Outbox transaccional

Origen de cada voto es una transacción local en Postgres del Relayer:

```
voter_intent (id, protocol_election_id, chain_ref, payload, status, attempts, created_at, last_error)
status: pending | broadcasting | confirmed | failed_perm
```

- El Backend escribe el `voter_intent` en la misma transacción que confirma su
  estado interno; la propagación al worker es por `LISTEN/NOTIFY` o cola interna.
- El worker toma `pending` con `SELECT ... FOR UPDATE SKIP LOCKED` y avanza.
- Idempotencia: `nullifierHash` único; doble inserción se descarta a nivel DB.

### Estado de transacción

```
broadcast_attempt (intent_id, chain_ref, nonce, tx_hash, gas, status, sent_at, mined_at)
```

- Cada intento registra `nonce` y `tx_hash`.
- Confirmación = el receipt llega y `nullifierHash` aparece on-chain.
- `failed_perm` requiere intervención humana documentada.

### Multi-cadena

- `relayer_chain` registra cadenas operativas:
  ```
  chain_ref (PK), chain_id, rpc_url, ws_url, contract_addr, signer_kid, max_gas_gwei,
  confirmations_required, paused (bool), notes
  ```
- Cada `chain_ref` tiene un worker independiente con su propia gestión de nonce y
  su propio signer (`kid` resolvible vía P12).
- Una elección se ata a un `chain_ref` al deploy del contrato (P11).
- Añadir/quitar/pausar `chain_ref` se hace por API interna (P03) con scope
  `relayer.registry`.

### Hot reload

- El Relayer escucha cambios en `relayer_chain` (LISTEN/NOTIFY o polling de
  versión).
- Al detectar cambio:
  - Si `paused = true`: worker drena en curso, espera pendientes y para.
  - Si nuevo `chain_ref`: arranca worker.
  - Si cambia `rpc_url`: recicla cliente con backoff.
- Sin reinicio del proceso. Audit log registra cada cambio (`relayer.chain.update`).

## Gestión de nonce

- Nonce se calcula desde DB (último intento confirmado o broadcasting) más uno;
  fallback al `getTransactionCount("pending")` si no hay estado local.
- Stuck transaction detection: si una tx lleva > T minutos sin minar y la
  red sigue activa, se programa replacement con mismo nonce y gas mayor.
- Nonce gap > N (P06 alerta): worker pausa nuevas y eleva alerta.

## Backpressure

- Cola pending por `chain_ref` con tope. Si se alcanza:
  - Productor (Backend) recibe error retryable.
  - Frontend muestra "tu voto se está procesando" sin pérdida.
  - Audit log y métrica registran el evento.

## Verificación de inclusión

- Tras receipt OK, el worker llama view `ballotBox.hasNullifier(nullifierHash)`
  para confirmar persistencia (no solo el receipt).
- Solo entonces marca `confirmed` y emite recibo firmado al Backend (P12).

## Reorgs

- Esperar `confirmations_required` del `chain_ref` antes de marcar `confirmed`.
- Si tras confirmar la tx se invalida por reorg profundo (excepcional), el
  worker detecta divergencia con la view y reactiva el intento.
- Audit log explícito de cada reorg manejado.

## Configuración

Sigue P02. `relayer_chain` se siembra desde un YAML versionado por entorno o se
mantiene vía API interna en producción. La fuente activa se documenta por
modo (P02).

## Métricas mínimas (P06)

- `relayer_pending{chain_ref}`
- `relayer_confirmed_total{chain_ref}`
- `relayer_failed_perm_total{chain_ref}`
- `relayer_nonce_gap{chain_ref}`
- `relayer_broadcast_latency_seconds{chain_ref,quantile}`
- `relayer_chain_reload_total`

## Estado final esperado

- Outbox + worker + receipt verificado on-chain.
- Multi-cadena con worker por `chain_ref` y hot reload sin reinicio.
- Tests:
  - Pérdida de proceso a mitad de broadcast no duplica ni pierde el voto.
  - Pausa de un `chain_ref` drena correctamente.
  - Replacement de tx stuck funciona.
  - Reorg simulado se reconcilia.
- Documento `docs/relayer-runtime.md` con el detalle.

## Riesgos

- **Doble broadcast tras crash**: detección por `nullifierHash` único + lectura
  de receipt antes de remitir.
- **Worker bloqueado por RPC lento**: timeout por operación + circuit breaker.
- **Drift entre `relayer_chain` y la realidad**: API interna obligatoria; lectura
  directa de DB en producción no permitida (audit log lo detectaría como ausencia
  de evento `relayer.chain.update`).

## Fuera de alcance

- Topología de la red Besu y WireGuard: `P14-PREMIUM-NETWORK`.
- Firma de receipts y bundle: `P12-SIGNED-ARTIFACT-CHAIN`.
- Despliegue en k8s: `P18-K8S-FUTURE`.

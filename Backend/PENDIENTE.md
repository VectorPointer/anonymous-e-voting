# Backend - Pendiente

Tracking puntual del estado actual del módulo. La arquitectura final
end-to-end vive en `plans/`; aquí solo se enumera qué falta concreto en
Backend respecto a esos planes.

## Estado actual (revalidado contra el código)

- API interna separada en `/internal/v1/...` con `internalAuthMiddleware`
  (`Backend/src/app.ts:62`, `Backend/src/routes/internal/index.ts`). Todavía
  un solo `INTERNAL_API_KEY` global, sin `kid` ni scopes (cierre en P03).
- `TRUST_PROXY_HOPS` configurable (`Backend/src/config/env.ts:46`).
- `snapshotSignature` propagado y verificado contra `CA_SIGNING_PUBLIC_KEY`
  cuando está configurada (`Backend/src/services/elections/census-freeze.service.ts:85-133`).
- `BUNDLE_SIGNING_PRIVATE_KEY` sigue `optional` (`config/env.ts:52`).
- `ChainLogService` escanea `VoteCast` y dedup por nullifier
  (`services/chain-log.service.ts`); no proyecta a `votesCount`.
- `link-vote` activo en `routes/elections.routes.ts:236`.
- `users.routes.ts` solo exige `authMiddleware`, sin role gate.

## Pendiente

### 1. Cliente Relayer y encolado del voto
No existe `RelayerClientService`. El voto debe encolarse en `jobs` y devolver
`202 Accepted` con `jobId`. Cubierto por `P13-RELAYER-RUNTIME` (outbox) y por
el contrato de cliente que el Backend produce.

### 2. Projection chain-derived de votos aceptados
`ChainLogService` ya tiene la base. Falta:
- Job `poll-chain.handler` que upsert idempotente por nullifier.
- Incremento atómico de `votesCount` y marca de `hasVoted` por proyección,
  no por cliente.
- Retirar `link-vote` (cierra POTENTIAL #3).

Cubierto por `P05-AUTH-IDENTITY-HARDENING` (eliminación de `link-vote`) y
`P13-RELAYER-RUNTIME` (verificación on-chain antes de marcar `confirmed`).

### 3. Tally real (sin plaintext del admin)
`publish-tally.handler` orquesta scripts externos y solo soporta free-tier
inline. Falta `TallyCoordinatorService` que:
1. Recibe descifrados parciales firmados de los trustees con prueba
   Chaum-Pedersen (`P10-TALLY-CRYPTO`).
2. Combina cuando hay `≥ threshold` shares y verifica.
3. Compara con el agregado on-chain antes de persistir resultado.

Cubierto por `P10-TALLY-CRYPTO` y `P12-SIGNED-ARTIFACT-CHAIN`.

### 4. Validación on-chain del resultado antes de publicar
Antes de `UPDATE elections SET results`, leer `getAllMessagePoints()` y
comparar con el plaintext recompuesto. Estado `TALLY_MISMATCH` y alerta si
discrepan. Cubierto en P10.

### 5. Tests E2E
`Backend/tests/integration/e2e-vote.test.ts` con docker-compose dedicado:
happy path, doble voto, voto fuera de ventana, snapshotHash tampering,
merkleRoot tampering. Cubierto por gates de `P15-RELEASE-SUPPLY-CHAIN`.

### 6. Keyset con `kid` para CA y Bundle signing
- `CA_SIGNING_PUBLIC_KEY` → `CA_SIGNING_PUBLIC_KEYS` (JSON `{kid: pem}`); el
  CA incluye `kid` en la respuesta de freeze; verificador resuelve por `kid`.
- `BUNDLE_SIGNING_PRIVATE_KEY` deja de ser `optional` en `production-isego`;
  obligatoria con `kid`.

Cubierto por `P12-SIGNED-ARTIFACT-CHAIN` y `P05-AUTH-IDENTITY-HARDENING`.

### 7. Hardening de auth
- `users/search` con scope `users.search`, role admin, paginación, rate limit
  por `(realIp, sessionId, endpoint)`.
- Refresh token rotation con detección de family-id.
- `INTERNAL_API_KEY` global → keyset con `kid` y scopes por endpoint.

Cubierto por `P03-INTERNAL-API` y `P05-AUTH-IDENTITY-HARDENING`.

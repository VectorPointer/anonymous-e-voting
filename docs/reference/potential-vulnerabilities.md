# Potential Vulnerabilities

Estado revalidado leyendo el código actual. Cada item indica:
- **Estado**: abierto / parcial / cerrado.
- **Plan que lo cierra definitivamente** según el refactor de `plans/`.

## Hallazgos

### 1. DKG_IMPORT_API_KEY estática y global
- **Estado**: parcialmente cerrado.
- **Cambio observado**: `import-dkg-artifact` se ha movido a la API interna en
  `Backend/src/routes/internal/elections.routes.ts:170` bajo
  `internalAuthMiddleware`. Ya no existe `DKG_IMPORT_API_KEY` dedicado; usa
  `INTERNAL_API_KEY` global (`Backend/src/middleware/internal-auth.middleware.ts:27`).
- **Riesgo residual**: sigue siendo una **única** credencial de servicio para
  todos los endpoints internos, sin `kid`, sin scope por endpoint, sin rotación.
- **Cierre definitivo**: `P03-INTERNAL-API` (mTLS o keyset bearer con `kid` y
  scopes por endpoint) + `P05-AUTH-IDENTITY-HARDENING` (token efímero por
  elección con audience = `portalElectionId`).

### 2. Enumeración de usuarios autenticados
- **Estado**: abierto.
- **Evidencia**: `Backend/src/routes/users.routes.ts:13` solo exige
  `authMiddleware`; el frontend sigue invocando el endpoint en
  `Frontend/src/clients/endpoints.ts:16`. Sin role gate, sin contexto de
  elección, devuelve `id`, `email`, `name`.
- **Cierre**: `P05-AUTH-IDENTITY-HARDENING` (scope `users.search`, role admin,
  paginación obligatoria, rate limit estricto, audit log).

### 3. `link-vote` cliente-confirmable
- **Estado**: abierto.
- **Evidencia**: `Backend/src/routes/elections.routes.ts:236` sigue presente
  con solo `authMiddleware`.
- **Cierre**: `P05-AUTH-IDENTITY-HARDENING` retira el endpoint y obliga a que
  `hasVoted` se proyecte únicamente desde `ChainLogService` (Backend/PENDIENTE
  item 2). `chain-log.service.ts` ya escanea `VoteCast` y dedup por nullifier
  — falta cablear la projection a `votesCount` y eliminar `link-vote`.

### 4. Cadena de confianza de firmas — incompleta
- **Estado**: parcial.
- **Cambios observados respecto a la revisión anterior**:
  - CA firma snapshot obligatoriamente:
    `CA/src/services/census-freeze.service.ts:64` produce
    `snapshotSignature`.
  - Backend ya no descarta la firma:
    `Backend/src/services/ca/ca-admin-client.service.ts:96-105` valida y
    persiste `snapshotSignature`; `census-freeze.service.ts:85-133` la
    verifica si `CA_SIGNING_PUBLIC_KEY` está configurada (rechaza el freeze
    si la firma no verifica). En dev sin la clave, solo loggea warning.
- **Riesgos residuales**:
  - `BUNDLE_SIGNING_PRIVATE_KEY` sigue siendo `optional` en
    `Backend/src/config/env.ts:52`; sin firma de bundle el frontend no puede
    verificar.
  - Frontend parsea `signature` y `bundleSignatureEd25519` en
    `Frontend/src/clients/parsers.ts` pero no los verifica criptográficamente.
  - `CA_SIGNING_PUBLIC_KEY` es única, sin keyset con `kid` (rotación implica
    downtime).
- **Cierre**: `P12-SIGNED-ARTIFACT-CHAIN` (verificación obligatoria en cada
  consumidor, keysets con `kid`, `/.well-known/keys/*.json`). El tracking de
  vuln #4 deja de aplicar el día que `pti audit verify-bundle` rechaza un
  bundle con firma faltante.

### 5. Rate limiting y configuración de proxy
- **Estado**: parcial.
- **Cambios observados**:
  - `Backend/src/app.ts:19` ahora usa `env.TRUST_PROXY_HOPS` (configurable).
  - CA mantiene rate limit en `/registration-access` y `/register`.
- **Riesgos residuales**:
  - Identidad del rate limiter sigue centrada en `req.ip`, no en
    `(realIp, userId|sessionId, endpoint)`.
  - Códigos de censo siguen permitiendo solo 6 caracteres
    (`CA/src/repositories/election-census.repository.ts:53`); con bcrypt
    como hash, no Argon2id.
- **Cierre**: `P05-AUTH-IDENTITY-HARDENING` (códigos ≥ 12 chars + Argon2id +
  rate limit por tupla + whitelist de proxies).

### 6. `path-to-regexp@8.3.0` con CVE
- **Estado**: cerrado.
- **Evidencia**: `Backend/package-lock.json:4411`, `CA/package-lock.json:2193`,
  `Relayer/package-lock.json:1326` reportan `path-to-regexp@8.4.0`.
- **Acción**: mantener `npm audit` como gate de CI según
  `P15-RELEASE-SUPPLY-CHAIN`.

## Resumen

| # | Tema | Estado | Plan |
|---|---|---|---|
| 1 | Credencial estática para imports DKG | Parcial | P03 + P05 |
| 2 | Enumeración de usuarios | Abierto | P05 |
| 3 | `link-vote` falsificable | Abierto | P05 (+ Backend/PENDIENTE 2) |
| 4 | Verificación de firmas extremo a extremo | Parcial | P12 |
| 5 | Rate limit / proxy / códigos censo | Parcial | P05 |
| 6 | `path-to-regexp` | Cerrado | — |

## Verificación de esta pasada

- Lectura directa de los archivos referenciados; no se ha re-ejecutado `npm
  audit` ni el banco de tests.
- Se elimina la sección "qué falta por hacer" porque ese contenido ya vive en
  los planes finales (P03, P05, P12, P15). Los items abiertos quedan
  trazables por el plan correspondiente.

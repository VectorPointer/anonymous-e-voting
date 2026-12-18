# CA - Pendiente

## Estado actual (revalidado contra el código)

- Freeze del censo construye snapshot canónico, calcula `snapshotHash` y
  **firma** con `CA_SIGNING_PRIVATE_KEY`
  (`CA/src/services/census-freeze.service.ts:64`); produce `snapshotSignature`
  hex que el Backend verifica.
- `CA_SIGNING_PRIVATE_KEY` es **obligatoria** en `CA/src/config.ts:71`.
- Rate limiting activo en `/registration-access` y `/register`
  (`CA/src/app.ts`).
- Limpieza legacy de columnas hecha.

## Pendiente

### 1. Endpoint de auditoría del registro
Listado de recibos firmados emitidos durante el registro para auditor
externo. Sin él, la completitud del censo no es verificable de forma
independiente. Cubierto por `P12-SIGNED-ARTIFACT-CHAIN` (bundle agrega los
recibos firmados) y `P16-OPS-RUNBOOKS` (`auditor/verify-snapshot.md`).

### 2. Log auditable de operaciones de registro
Persistir cada alta/baja/uso de credencial como evento append-only firmado.
Cubierto por `P06-AUDIT-OBSERVABILITY` (sink primario NDJSON con
hash-chain) aplicado al CA.

### 3. Códigos de censo más fuertes
`election-census.repository.ts:53` permite códigos de 6 caracteres y los
hashea con bcrypt. Cubierto por `P05-AUTH-IDENTITY-HARDENING`: ≥ 12
caracteres, Argon2id, rate limit por código + IP, bloqueo tras N intentos,
borrado tras `freeze-census`.

### 4. Keyset rotable con `kid`
`CA_SIGNING_PRIVATE_KEY` única implica downtime al rotar. Pasar a keyset
`{ active: kid, keys: { kid: { ... } } }` con `kid` en el payload firmado.
Cubierto por `P12-SIGNED-ARTIFACT-CHAIN`.

### 5. Tests
Sin tests unitarios ni de integración del módulo. Necesarios al menos:
freeze idempotente, firma reproducible, rechazo de censo duplicado, rate
limit. Cubierto como gate por `P15-RELEASE-SUPPLY-CHAIN`.

### 6. Borrado de credenciales tras freeze
Tras `freeze-census` borrar preimágenes de códigos. Justificación de
minimización en `P08-COMPLIANCE-DATA-LIFECYCLE`.

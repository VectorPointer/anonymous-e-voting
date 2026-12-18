# P05-AUTH-IDENTITY-HARDENING — Autenticación, sesiones y rotación de claves

| Campo | Valor |
|---|---|
| Tipo | Seguridad / aplicación |
| Alcance | Backend, CA, Frontend |
| Estado | Final |
| Prioridad | P0 antes de internet |

## Objetivo

Eliminar las vulnerabilidades operativas de autenticación y autorización
identificadas en `../docs/reference/potential-vulnerabilities.md` y dejar la base lista para crecer:
sesiones cortas y revocables, claves de firma con `kid` rotables, scopes explícitos
por endpoint, y auditoría de cada operación sensible.

## Problemas a cerrar

1. `DKG_IMPORT_API_KEY` global y estático protege un endpoint que muta artefactos
   críticos por elección.
2. Cualquier usuario autenticado puede enumerar usuarios (PII) sin control de rol.
3. `link-vote` permite al cliente marcar `hasVoted` sin confirmación on-chain.
4. `CA_SIGNING_PUBLIC_KEY` única; rotar implica downtime.
5. Rate limiting basado en `req.ip` con `trust proxy = 1` fijo, sensible a la
   topología de despliegue.
6. Códigos de censo de 6 caracteres potencialmente bruteforceables.

## Diseño

### Sesiones de usuario

- Auth de admin/auditor: email + password (Argon2id) + JWT corto (≤ 15 min) con
  refresh rotativo.
- Refresh token persistido server-side, asociado a `userId`, `userAgent` y `ip`,
  con `family-id` para detectar reutilización (rotation detection).
- Logout invalida el `family-id`.
- Sesión incluye `kid` del JWT signing key.

### Roles y scopes

- Roles: `admin`, `auditor`, `voter`, `service`.
- Cada endpoint declara el scope mínimo. Eliminar `requireAuth` genérico.
- `voter` no puede llamar endpoints de admin ni de auditor por construcción.
- Enumeración de usuarios solo accesible a `admin` con paginación obligatoria y
  scope explícito `users.search`. Rate limit estricto.

### Confirmación de voto (cierre de vuln #3)

- `link-vote` se elimina como endpoint cliente-confirmable.
- El estado `hasVoted` y `receiptHash` se proyectan únicamente desde
  `ChainLogService` (ver `Backend/PENDIENTE.md` item 2).
- El cliente recibe `receiptHash` firmado por el Relayer; el Backend verifica la
  firma y la presencia del `nullifier` on-chain antes de marcar `hasVoted`.

### Claves con `kid` (cierre de vulns #1 y #4)

Toda firma simétrica o asimétrica del producto vive en un keyset:

```ts
{
  active: 'kid-2026-05',
  keys: {
    'kid-2026-05': { algo: 'EdDSA', publicKey: '...', privateKey: '...' },
    'kid-2026-02': { algo: 'EdDSA', publicKey: '...' /* solo verificación */ }
  }
}
```

- Firma siempre con `active`. Verificación admite cualquier `kid` presente con
  `publicKey`.
- `DKG_IMPORT_API_KEY` se sustituye por **token efímero por elección** firmado por
  el Backend admin: scope `tally.import`, `audience` = `portalElectionId`, TTL
  corto (≤ 30 min).
- `CA_SIGNING_PUBLIC_KEYS` pasa a ser keyset; `freeze-census` incluye `kid` en el
  payload firmado.
- Rotación documentada: emitir kid nuevo, esperar T1 a que servicios lo adopten,
  cambiar `active`, retirar el kid antiguo en T2.

### Códigos de censo y registro

- Largo mínimo 12 caracteres alfanuméricos con entropía suficiente.
- Hash en DB con Argon2id (no comparación constante con código pelado).
- Rate limit por código y por IP. Bloqueo temporal tras N intentos.
- Eliminación inmediata de códigos tras `freeze-census`.

### Rate limiting (cierre de vuln #5)

- `trust proxy` configurable por entorno y verificado contra una whitelist explícita
  de IPs de proxy (no `1` ciego).
- Identidad para rate limiter: `(realIp, userId|sessionId, endpoint)`.
- Burst y sustained limits por endpoint. Defaults conservadores:
  - `/auth/login` 10/min/IP, 100/h/IP.
  - `/auth/register-access` 30/min/IP, 200/h/IP.
  - `/api/...` 60/min/sesión.
- Backend mantiene la métrica de rechazos por endpoint y dispara alerta (P06) si
  excede umbral sostenido.

### Headers anti-CSRF

- APIs públicas usan tokens JWT en `Authorization` (no cookies para auth principal).
- Si se usan cookies de sesión: `SameSite=Strict`, `Secure`, `HttpOnly`, prefix
  `__Host-`. Token CSRF en header obligatorio.

## Audit log

Cada operación sensible escribe entrada inmutable (P06):

- Login/logout, refresh, fallos de auth.
- Cambio de rol, alta/baja de admin.
- Freeze de censo, apertura/cierre de votación, deploy de contrato.
- Import DKG, import tally, mutaciones de relayer registry.

Campos: `ts`, `actor.userId`, `actor.kid`, `actor.ip`, `endpoint`, `result`,
`portalElectionId?`, `chainRef?`, `requestId`.

## Tests obligatorios

- Test de fuerza bruta contra códigos de censo (Argon2id + rate limit).
- Test de reutilización de refresh token (rotation detection).
- Test de bypass de rol: `voter` llamando endpoints `admin` debe rechazar 403.
- Test de keyset rotation: dos `kid` activos simultáneos verifican correctamente.
- Test de redaction: ningún log o trail expone secret/token/password en claro.

## Estado final esperado

- Cero credenciales globales de servicio. Todo endpoint interno (P03) usa scope +
  keyset.
- `link-vote` retirado; `hasVoted` solo se setea desde projection on-chain.
- Enumeración de usuarios protegida por rol y rate limit.
- Sesiones revocables; tablero admin de sesiones activas.
- Documento `docs/security-controls.md` enumera cada control y su test.
- CI corre OWASP ZAP baseline contra staging y exige zero high findings.

## Riesgos

- **Migración de auth rompe demos**: cambios coordinados con P02 (config schema)
  y P03 (internal API). Hacer una sola pasada coordinada por release.
- **Rotación mal documentada**: P07-INCIDENT-RECOVERY incluye runbook paso a paso.
- **Rate limit excesivo en admin durante demos**: defaults conservadores con
  override por entorno explícito; nunca relajar en `production-isego` sin audit log.

## Fuera de alcance

- TLS y headers HTTP a nivel proxy: ver `P04-INTERNET-SECURITY`.
- Auth servicio-a-servicio: ver `P03-INTERNAL-API`.
- Firma de artefactos de protocolo: ver `P12-SIGNED-ARTIFACT-CHAIN`.

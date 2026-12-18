# P19-EDITIONS-CAPABILITIES — Modelo de ediciones y capacidades premium-first

| Campo | Valor |
|---|---|
| Tipo | Producto / arquitectura / negocio |
| Alcance | Backend, CA, Frontend, billing, gating |
| Estado | Final |
| Prioridad | P0 dentro del scope premium; estructura preparada para Free (P21) |

## Objetivo

Modelar las diferencias entre ediciones (Premium hoy; Free como evolución) como
**capacidades** explícitas y verificadas en el plano de servidor, no como flags
sueltos en el cliente. La diferencia entre clientes nunca depende de ramas de
código distintas, sino de un set declarativo.

## Modelo

### Capability set

```ts
type Capability =
  | 'election.create'
  | 'election.deploy.dedicated-chain'
  | 'election.deploy.shared-chain'
  | 'voters.max'                     // valor numérico
  | 'concurrent-elections.max'       // valor numérico
  | 'tally.threshold-decryption'
  | 'tally.transparent-decryption'
  | 'audit.full-trail-export'
  | 'support.sla.next-business-day'
  | 'support.sla.4h'
  | 'branding.custom-domain'
  | 'branding.custom-theme'
  | 'integration.sso-oidc'
  | 'integration.csv-import-large';

type Edition = {
  id: 'free' | 'premium' | 'enterprise';
  capabilities: Record<Capability, true | number>;
};
```

- El servidor consulta capabilities por `tenantId` antes de ejecutar la operación.
- Capabilities numéricas (`voters.max`) imponen límites duros con audit log al
  acercarse y rechazo al sobrepasar.

### Asignación

- Cada `tenant` tiene una edición asignada.
- Cambios de edición se registran en audit log con quién, cuándo, y de qué a qué.
- Override de capabilities individuales solo por contrato; nunca por bypass de
  código.

### Aplicación (cierre de vulns relacionadas con bypass)

- Middleware `requireCapability(cap)` por endpoint o por acción CLI.
- No se confía en el cliente: el Frontend puede mostrar/ocultar UI, pero la
  decisión de autorizar es del Backend.
- Tests adversariales que invocan endpoints sin capability esperan 403 con
  audit log.

## Edición Premium (hoy)

```yaml
id: premium
capabilities:
  election.create: true
  election.deploy.dedicated-chain: true
  election.deploy.shared-chain: true
  voters.max: 50000
  concurrent-elections.max: 5
  tally.threshold-decryption: true
  audit.full-trail-export: true
  support.sla.next-business-day: true
  branding.custom-domain: true
  branding.custom-theme: true
  integration.sso-oidc: true
```

### Garantías premium

- Cadena dedicada por cliente (P14).
- DKG ceremonia por elección (P09).
- Bundle firmado completo (P12).
- Audit log + verificador independiente (P06).
- DR + runbooks (P07, P16).
- SLA y soporte (capability `support.sla.*`).
- TLS, dominio y subdominios personalizados (P04).

## Edición Free (futura, ver P21)

- `election.deploy.shared-chain` (cadena compartida con otros tenants free).
- Límites duros bajos (`voters.max: 200`, `concurrent-elections.max: 1`).
- Sin DKG threshold por elección: clave única gestionada con keyset rotable
  (degrada el modelo de confianza de forma documentada).
- Sin custom domain ni SSO.
- Audit log local con retención corta.

Estructura preparada hoy mediante el `Capability` model; activación cuando se
diseñe formalmente en P21.

## Cobro y vigencia

- Estado de pago/suscripción es origen de la edición.
- Lapso de pago activa `tenant.suspended = true`:
  - Operaciones de escritura sensibles (crear elección, abrir votación,
    freeze-census) bloqueadas.
  - Lectura y descarga del bundle de elecciones pasadas se mantiene
    (compromiso de durabilidad del resultado).
- Reactivación restablece capabilities; audit log lo refleja.

## Cierre del bug "vote during paused" (vuln #15 de POTENTIAL)

- `requireCapability('voting.active')` es función de:
  - Edición y vigencia.
  - Estado de la elección (no `paused`, no `closed`).
- Test E2E intenta votar con elección pausada → 409 + audit log.

## Concurrencia y race conditions (vuln #14 / #16)

- Cualquier operación que toca `Election.status` usa transacción con
  `SELECT ... FOR UPDATE` y validación post-commit.
- Tests deterministas con dos clientes concurrentes confirman idempotencia y
  rechazo del segundo.

## Frontend

- Adapta UI según `GET /api/me/capabilities` cacheado con TTL corto.
- Nunca asume capability local; la decisión final siempre es del servidor.

## Estado final esperado

- Capabilities declaradas en `Shared/src/editions/capabilities.ts`.
- Premium 100% cubierto.
- Middleware aplicado a cada endpoint relevante con tests.
- `pti audit edition-history <tenant>` lista cambios de edición.
- Documento `docs/editions.md`.

## Riesgos

- **Bypass por endpoint olvidado**: gate en CI: cada handler nuevo en una lista
  de paths debe declarar capability requerida o explicit `none`.
- **Capability acumulativa por accidente**: tests que suman ediciones
  comprueban que upgrades no eliminan capabilities sin transición documentada.
- **Cliente con cobro fallido pierde datos**: capability suspendida ≠ borrado;
  retención mínima documentada (P08).

## Fuera de alcance

- Personalización por cliente concreto: `P20-MODULAR-CUSTOMIZATIONS`.
- Activación de Free: `P21-FREE-FUTURE`.
- Branding visual: ver kit Frontend (no es un plan separado).

# P06-AUDIT-OBSERVABILITY — Audit log, logs estructurados, métricas y alertas

| Campo | Valor |
|---|---|
| Tipo | Operación / seguridad / cumplimiento |
| Alcance | Todos los servicios, runtime y CLI |
| Estado | Final |
| Prioridad | P0 antes de internet |

## Objetivo

Cada operación sensible deja un rastro verificable; cada métrica relevante alimenta
una alerta accionable; y los logs operativos son consumibles por máquinas, no solo
por humanos. El sistema es auditable a posteriori sin acceso al código.

## Tres planos disjuntos

| Plano | Qué captura | Audiencia | Mutabilidad |
|---|---|---|---|
| **Audit log** | Operaciones sensibles del producto y del CLI | ISEGO compliance + auditor externo | Append-only firmado |
| **Service logs** | Eventos estructurados de runtime (request, error, job) | Operadores ISEGO | Mutable con retención |
| **Metrics** | Series temporales numéricas | Operadores + alertas | Agregadas |

No mezclar planos. Un INFO de runtime no aparece en audit log; una entrada de
audit log no se mete en logs operativos.

## Audit log

### Eventos cubiertos

- Auth: login, logout, refresh, password change, MFA enroll.
- Roles: alta/baja de admin/auditor, cambio de scope.
- Producto: crear/editar/borrar elección, freeze de censo, abrir/cerrar votación,
  deploy de contrato, import DKG, import tally.
- Operación CLI: cualquier `pti ops *` y `pti audit *` en `production-isego`.
- Internal API: cada llamada con `caller`, `scope`, `endpoint`, `result`.
- Acceso a datos sensibles: descargas de censo, exports, dumps de DB.

### Formato

Una línea JSON por evento (NDJSON):

```json
{
  "ts": "2026-05-06T11:42:03.118Z",
  "id": "01HXYZ...",
  "actor": { "user_id": "...", "service": null, "ip": "10.10.0.1", "kid": "kid-2026-05" },
  "action": "election.freeze-census",
  "subject": { "portal_election_id": "..." },
  "request_id": "req_...",
  "result": "ok",
  "details": { "merkleRoot": "0x...", "snapshotHash": "0x..." }
}
```

### Almacenamiento

- Sink primario: append-only file (rotación por tamaño, no por tiempo) con
  `chmod 0640` y propiedad del usuario de servicio.
- Sink secundario: stdout para captura por agente (journald, fluentbit) y envío
  fuera del host.
- Sink terciario opcional (P18): índice cifrado (Loki + tenant) en cluster.
- Cada archivo cerrado se sella con su hash SHA-256 y se firma con el keyset de
  audit (P12). El siguiente archivo abre con `prev_hash` apuntando al anterior
  (cadena hash).

### Verificación

- `pti audit verify-trail --since <date>` recorre la cadena hash y verifica firmas.
- `pti audit show-trail --filter ...` consulta entradas con redacción aplicada.
- En cluster, un Job periódico verifica integridad y exporta evidencia firmada.

### Retención

- Audit log: 7 años o lo que exija jurisdicción (ver `P08-COMPLIANCE-DATA-LIFECYCLE`).
- Hash de cada archivo y firmas se conservan aunque se transfiera frío.

## Service logs

### Formato

Un objeto JSON por línea con campos mínimos:

```
ts (RFC3339), level (debug|info|warn|error), service, request_id, span_id?, user_id?,
session_id?, portal_election_id?, chain_ref?, msg, ...
```

### Niveles

- `debug` no se emite en producción salvo override puntual con TTL.
- `info` para hitos de request: in/out, latencia, status.
- `warn` para condiciones recuperables que requieren atención.
- `error` solo para fallos no recuperables; siempre con stack y `request_id`.

### Redacción

- Logger central aplica filtros por nombre (`*KEY`, `*SECRET`, `*TOKEN`, `password`,
  `Authorization`, `Cookie`).
- Cuerpos de request/response **no** se loguean por defecto. Si un endpoint debe
  loguear payload, lo hace explícitamente y sin secretos.
- Test obligatorio: serializar un objeto con esos campos y verificar que salen
  redactados.

### Correlación

- `request_id` generado en el proxy (cabecera `X-Request-Id`) y propagado.
- Spans entre servicios usan `traceparent` (W3C Trace Context).
- Un evento de audit incluye `request_id` para cruzar planos.

### Retención

- Logs operativos: 30-90 días por defecto. Override por servicio si compliance
  exige más.
- Rotación por tamaño + tiempo, comprimida.

## Métricas

### Mínimas por servicio

- HTTP: requests por endpoint, status, latencia (p50/p95/p99).
- Errores: tasa por tipo.
- Cola/jobs (Backend, Relayer): pending, processed, failed, age.
- DB: pool size, queries/s, slow queries.
- Auth: login success/fail, rate-limit hits.
- TLS: certificate expiry days.

### Específicas

- Backend: votos pendientes en cola, votos confirmados on-chain, drift entre cola
  y projection.
- Relayer: nonce gap por chainRef, pending intentions, broadcast failures.
- TrusteeRouter: conexiones activas por trustee, mensajes/s.
- Besu (host-side): peer count, last block, sync status.

### Sinks

- Default: Prometheus exposition (`/metrics` solo en internal API).
- Recolección: Prometheus en VPN o cluster.
- Visualización: Grafana, dashboards versionados en repo (`DevOps/observability/`).

## Alertas

### Reglas mínimas

- 5xx tasa > 1% durante 5 min.
- p99 > umbral por endpoint.
- Cert TLS expira en < 14 días.
- Nonce gap del Relayer > 5 durante 10 min.
- Audit sink no recibe eventos esperados durante ventana operativa.
- Drift cola↔projection del Backend.
- Login fail rate > umbral (señal de bruteforce).

### Pipeline

- Alertmanager (o equivalente) → notificación a canal operativo y, en P0, a un
  responsable de guardia.
- Cada alerta documenta runbook en `docs/alerts/<alert-name>.md`.

## Privacidad

- Logs y métricas no contienen votos en claro, secretos, ni PII evitable.
- IP del votante: si se loguea, se trunca a /24 y se hashea con sal rotativa por
  ventana corta. Justificación documentada en `P08-COMPLIANCE-DATA-LIFECYCLE`.

## Estado final esperado

- `docs/observability.md` describe los tres planos, los sinks y las alertas.
- Un evento de audit puede demostrarse con `pti audit verify-trail` desde cero.
- Dashboards básicos en `DevOps/observability/grafana/` versionados.
- CI corre un test que verifica:
  - Cada evento de audit declarado en `Shared/audit/events.ts` tiene un test
    productor y consumidor.
  - El logger redacta los campos prohibidos.
  - El proxy añade `X-Request-Id` si no viene del cliente.

## Riesgos

- **Audit log se llena el disco**: rotación + alerta de espacio + retention frío
  documentados.
- **PII en logs por accidente**: redactor centralizado + tests + revisión de PR
  obligatoria para cambios en logger.
- **Alertas ruidosas**: cada nueva alerta exige umbral validado en staging antes de
  producción.

## Fuera de alcance

- Sistema SIEM externo: out of scope; los sinks permiten integrar con uno cuando
  sea relevante.
- Tracing distribuido completo (OpenTelemetry collector + backend): plan futuro,
  pero la propagación de `traceparent` ya queda preparada.
- DR de audit log: ver `P07-INCIDENT-RECOVERY`.

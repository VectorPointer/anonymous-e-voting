# P07-INCIDENT-RECOVERY — Backups, disaster recovery, rotación de claves e incidentes

| Campo | Valor |
|---|---|
| Tipo | Operación / continuidad / seguridad |
| Alcance | Datos productivos, claves, runbooks, comunicación |
| Estado | Final |
| Prioridad | P0 antes de la primera elección con valor real |

## Objetivo

Sobrevivir incidentes operacionales (caída de host, disco perdido), de seguridad
(clave comprometida, token filtrado) o de protocolo (artefacto manipulado) sin
perder elecciones en curso ni invalidar resultados pasados, y con un tiempo de
recuperación medido y aceptado.

## Datos a proteger

| Origen | Categoría | RPO objetivo | RTO objetivo |
|---|---|---|---|
| Postgres Backend | Crítico (estado de elección, roles, sesiones) | ≤ 15 min | ≤ 1 h |
| Postgres CA | Crítico (censo, recibos firmados) | ≤ 15 min | ≤ 1 h |
| Postgres Relayer | Crítico (outbox, nonce state) | ≤ 5 min | ≤ 30 min |
| Artefactos públicos firmados | Crítico-inmutable | 0 (replicar al cierre) | ≤ 2 h |
| `Trustees/data/` (DKG, shares) | Crítico-inmutable por trustee | 0 (cada trustee lo conserva) | ≤ 4 h |
| Audit log | Crítico-inmutable | 0 (sello hash + sink secundario) | ≤ 1 h |
| Logs operativos | Útil | ≤ 1 h | ≤ 4 h |
| Métricas | Útil | ≤ 1 h | ≤ 4 h |

## Backups

### Estrategia

- **Base**: snapshots Postgres `pg_basebackup` + WAL streaming a sink remoto.
- **Lógico**: `pg_dump` periódico cifrado (ver claves más abajo) como red de
  seguridad ante corrupción lógica.
- **Artefactos públicos**: copiar al sink remoto al momento de generarse, además
  del primario.
- **Audit log**: dual-sink desde el origen (P06).
- **Trustees externos** mantienen su propio backup local; la responsabilidad es
  del operador externo y se documenta en su runbook (P17-CLIENT-KIT-EXTERNAL).

### Cifrado

- Backups cifrados en cliente con `age` o `gpg` antes de salir del host.
- Clave de cifrado de backups en keyset separado (no compartida con audit ni con
  TLS); rotación documentada.
- Clave pública distribuida; clave privada custodiada offline (o en HSM si lo hay).

### Destino

- Mínimo 3-2-1: 3 copias, 2 medios distintos, 1 fuera de sitio.
- Sink off-site cifrado lado cliente; el proveedor no necesita ser confiable para
  el contenido.

### Verificación

- Restore de prueba mensual contra entorno de staging (P02 mode `staging`).
- Hash + firma de cada backup; verificación al restaurar.
- Job semanal en CI/cron verifica integridad de los últimos N backups.

## Disaster recovery

### Procedimientos

- `docs/runbooks/dr-postgres.md`: restore de Postgres a un punto en el tiempo (PITR).
- `docs/runbooks/dr-host-loss.md`: pérdida de host completo (ISEGO o externo).
- `docs/runbooks/dr-audit-restore.md`: reconstrucción de cadena hash desde sink
  secundario.
- Cada runbook incluye precondiciones, pasos numerados, validación postcondición,
  estimación de tiempo y propietario.

### Pruebas

- Drill DR cada 3-6 meses contra staging.
- Drill DR de `Trustees/data/` (un trustee pierde su disco) cubre recuperación
  desde shares de los otros (si aplica) y, si no aplica, exige re-DKG documentado.

## Rotación de claves

Rotación programada y de emergencia para cada keyset:

| Keyset | Sirve para | Periodo programado | Plan emergencia |
|---|---|---|---|
| TLS público | terminación HTTPS | ACME 60 días | revocación + reemisión inmediata |
| Backend JWT | sesiones | 90 días | invalidar todas las sesiones, force re-login |
| Audit log signing | sello de archivos | 1 año | re-sello de archivos vivos; archivo viejos quedan firmados con kid retirado |
| Bundle/protocol signing (P12) | bundle público, recibos | 1 año o por elección | depende de estado: si elección activa, freeze procedural |
| CA signing (censo) | snapshot, recibos de registro | por elección o 1 año | re-firmar artefactos vivos |
| Internal API (P03) | mTLS o keyset bearer | 90 días | revocar peer comprometido, distribuir nuevo cert |
| Backups | cifrado de backups | 1 año | nueva clave; backups antiguos siguen recuperables con clave anterior custodiada |

Cada rotación documenta:

1. Generar `kid` nuevo, distribuir clave pública.
2. Servicios admiten ambos `kid` durante T1 (ventana de adopción).
3. Cambiar `active`.
4. Tras T2, retirar el `kid` antiguo.
5. Audit log registra cada fase.

## Respuesta a incidentes

### Clasificación

- **SEC-1** Compromiso confirmado de clave que firma producto (CA, bundle, audit, JWT).
- **SEC-2** Compromiso de credencial de usuario admin / service.
- **SEC-3** Acceso indebido a datos sensibles sin escalada confirmada.
- **OPS-1** Pérdida de host productivo.
- **OPS-2** Degradación severa (latencia, error rate).
- **OPS-3** Indisponibilidad de un servicio no crítico.

### Procedimiento estándar

1. Detección: alerta (P06) o reporte humano. Crear incidente con id.
2. Contención: aislar el componente afectado; tabla de acciones por clase.
3. Erradicación: rotar claves comprometidas, revocar sesiones, parchear.
4. Recuperación: DR si aplica; restaurar servicio.
5. Comunicación: a operadores, a clientes, a auditores externos según jurisdicción.
6. Postmortem: dentro de 7 días; en `docs/postmortems/<date>-<id>.md` sin culpas
   personales, con acciones concretas.

### Artefactos del incidente

- Audit log filtrado por ventana.
- Logs operativos relevantes.
- Snapshot de DB en el momento del incidente (si aplica).
- Decisiones tomadas y por quién.

## Comunicación

- Canal de incidentes interno (chat dedicado).
- Lista de contactos para clientes y auditores con SLA de notificación.
- Plantilla pública de incidente para `https://app.<root>/status` o equivalente.

## Estado final esperado

- Backups cifrados verificados automáticamente; alerta si falla.
- 4 runbooks DR ejecutables sin asistencia externa.
- Drill DR completo realizado al menos una vez antes de la primera elección real.
- Cada keyset tiene rotación programada en calendario operativo.
- Plantilla de incidente y postmortem en repo.
- Tabletop exercise de SEC-1 documentado.

## Riesgos

- **Backups encriptados con clave perdida**: keyset de backups bajo custodia
  separada; verificación de descifrado durante el drill DR.
- **DR no probado**: políticas de drill obligatorias; alerta si > 6 meses sin drill.
- **Trustees externos sin backup**: kit P17 incluye script de backup local; ISEGO no
  tiene acceso a sus shares.

## Fuera de alcance

- Hot standby multi-región: no aplica al MVP; se considera con P18 si llega.
- Cumplimiento legal sectorial: ver `P08-COMPLIANCE-DATA-LIFECYCLE`.

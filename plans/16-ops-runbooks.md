# P16-OPS-RUNBOOKS — Runbooks operativos para ISEGO, externos y auditor

| Campo | Valor |
|---|---|
| Tipo | Operación / documentación accionable |
| Alcance | Procedimientos diarios, ceremonia, incidentes, auditoría |
| Estado | Final |
| Prioridad | P0 antes de operar elecciones reales |

## Objetivo

Cada operación del sistema en producción se ejecuta siguiendo un runbook
versionado con: precondiciones, pasos numerados, validaciones intermedias,
postcondiciones y propietario. Sin runbook, la operación no se ejecuta en
`production-isego`.

## Audiencias

| Audiencia | Carpeta | Permisos |
|---|---|---|
| Operador ISEGO | `docs/runbooks/isego/` | Total sobre ISEGO; limitado sobre cliente |
| Operador externo (cliente) | `docs/runbooks/external/` | Solo su validador y su trustee |
| Auditor independiente | `docs/runbooks/auditor/` | Solo verificación, sin escritura |
| Soporte | `docs/runbooks/support/` | Diagnóstico read-only |

## Catálogo mínimo

### Ciclo de elección (ISEGO)

- `isego/election-create.md` — alta lógica de elección, parámetros, configuración.
- `isego/election-deploy-contracts.md` — deploy de `BallotBox`, `ElectionAnchor`,
  `TallyAnchor`, `BallotVerifier`.
- `isego/election-open-registration.md` — abrir registro de censo.
- `isego/election-freeze-census.md` — `pti ops freeze-census` (P11).
- `isego/election-open-voting.md` — apertura de ventana de voto.
- `isego/election-close-voting.md` — cierre y agregado on-chain.
- `isego/election-tally.md` — coordinación de descifrados parciales (P10).
- `isego/election-publish-bundle.md` — generar y publicar bundle (P12).
- `isego/election-archive.md` — archivado y baja de datos sensibles (P08).

### Ceremonias

- `isego/ceremony-mpc-setup.md` — Phase 2 del trusted setup (P09).
- `isego/ceremony-dkg.md` — orquestación DKG por elección.
- `external/ceremony-mpc-contribute.md` — para contribuyente externo.
- `external/ceremony-dkg-join.md` — para trustee externo.

### Infraestructura

- `isego/besu-validator-add.md` y `besu-validator-remove.md` (P14).
- `isego/wireguard-rotate.md`.
- `isego/relayer-chain-add.md` y `relayer-chain-pause.md` (P13).
- `isego/keyset-rotate.md` (genérico, parametrizado por keyset).
- `isego/cert-renew-failed.md`.

### Incidentes

- `isego/dr-postgres.md` — restore PITR.
- `isego/dr-host-loss.md` — pérdida de host.
- `isego/dr-audit-restore.md` — reconstrucción cadena hash.
- `isego/sec-key-compromise.md` — clave de firma comprometida.
- `isego/sec-credential-leak.md` — token o password filtrado.
- `isego/ops-relayer-stuck.md` — txs atascadas, nonce gap.
- `isego/ops-besu-fork.md` — divergencia de chain.

### Auditor

- `auditor/verify-bundle.md` — `pti audit verify-bundle`.
- `auditor/verify-trail.md` — `pti audit verify-trail`.
- `auditor/verify-snapshot.md`.
- `auditor/verify-tally.md`.
- `auditor/verify-release.md`.

### Externo (cliente)

- `external/install.md` — kit P17.
- `external/start-validator.md` y `stop-validator.md`.
- `external/dkg-keep-share.md` — backup y custodia.
- `external/incident-report.md` — qué reportar y cómo.

## Estructura común de runbook

```markdown
# <Nombre del runbook>

| Campo | Valor |
|---|---|
| Audiencia | isego / external / auditor / support |
| Severidad | rutina / crítica |
| Tiempo estimado | 10m / 1h |
| Propietario | <rol> |
| Última prueba | <fecha> |

## Precondiciones
- [ ] ...

## Pasos
1. ...
   - Comando: `pti ...`
   - Validación: ...

## Postcondiciones
- [ ] ...

## Rollback
...

## Audit log esperado
- Eventos: ...

## Contactos
- ...
```

## Pruebas y mantenimiento

- Cada runbook crítico se prueba en staging al menos cada 6 meses.
- Cada cambio de comportamiento del producto que afecta a un runbook obliga a
  actualizarlo en el mismo PR (gate en CI: si tocas cierto path de código,
  exige cambio en su runbook).
- Tabletop exercises: SEC-1 anual, OPS-1 semestral.

## Acceso

- Runbooks de ISEGO en repo privado (este). Se sincroniza copia firmada al portal
  interno para acceso rápido.
- Runbooks externos y de auditor: se entregan firmados como parte del kit P17.

## Estado final esperado

- Catálogo completo cubre cada operación crítica.
- Cada runbook tiene plantilla común y propietario asignado.
- CI verifica que cambios en código sensible vengan con cambio de runbook
  cuando corresponde.
- Tabletop SEC-1 ejecutado y postmortem en repo.

## Riesgos

- **Runbook obsoleto**: marca `Última prueba` y alerta si > 6 meses sin
  ejecución registrada.
- **Operador improvisa fuera del runbook**: cualquier desviación se documenta en
  audit log y motiva post-incidente.

## Fuera de alcance

- Procedimientos comerciales o de relación con cliente: fuera del scope técnico.
- Detalle del kit cliente: `P17-CLIENT-KIT-EXTERNAL`.

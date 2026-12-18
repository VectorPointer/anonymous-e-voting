# P02-CONFIG-TOOLING — Configuración explícita y CLI operativo

| Campo | Valor |
|---|---|
| Tipo | Producto / DevOps / DX / seguridad operativa |
| Alcance | Workspace, configuración, CLI operativo, runbooks |
| Estado | Final — la base operativa del producto |
| Prioridad | P0 |

## Objetivo

Convertir el repositorio en un producto operable, distribuible y reproducible:

- Equipo nuevo levanta el sistema sin scripts misteriosos ni defaults silenciosos.
- ISEGO ejecuta operaciones reales con plan/apply, audit log y validación previa.
- Operadores externos (empresa, auditor) usan un kit reducido firmado.
- La configuración nace de un schema único en TypeScript (Zod), del que se derivan
  tipos, validadores y JSON Schema para consumidores no-TS.
- Bash es detalle de implementación, no API pública. La API operativa pública es el
  CLI `pti`.

## Principios

1. **No implicit defaults**. Comandos operativos rechazan ejecuciones sin entrada
   explícita. Los únicos defaults permitidos son derivados de entradas explícitas y
   aparecen en el `Plan` antes de aplicar.
2. **Plan / Apply**. Todo comando con efectos serializa primero un plan, lo muestra,
   pide confirmación tipada y solo entonces aplica. `--dry-run` corta tras `Plan`.
3. **Configuration is a typed contract**. Modelo único Zod. La fuente actual es
   archivo explícito (`--config`) más entorno del proceso; k8s Secret/ConfigMap
   y Vault quedan como adapters futuros, no como requisito inicial. Producción
   no consume `.env` del repo: consume archivos protegidos fuera de git o env
   inyectado por el supervisor.
4. **Modes as first-class citizens**. `development-local`, `ci`, `staging`,
   `production-isego`, `external-operator`, `audit`. Cada modo extiende un schema base.
5. **One CLI, distribuible**. Paquete TS compilado a binario único (`esbuild --bundle`
   o `bun build --compile`). El mismo binario sirve para dev, CI, Job k8s.
6. **Confirmaciones tipadas**. En `production-isego`, operaciones destructivas exigen
   `--confirm-<resource> <token>` derivado del recurso (ej. `--confirm-election-id <uuid>`).
7. **Bash is implementation detail**. Los `*.sh` actuales son legacy operativo de
   transición; la API pública del producto es el CLI `pti`.

## Arquitectura

```
┌─────────────────────────────────────────────────────────────────────┐
│  Adapters: cli (local), kubeJob, externalKit                         │
└──────┬───────────────────┬──────────────────┬──────────────────────┘
       │                   │                  │
┌──────▼───────────────────▼──────────────────▼──────────────────────┐
│  Core (puro, sin I/O directo)                                       │
│  domain/{blockchain,ceremonies,relayer,wireguard}                   │
│  planner • audit-trail • secrets • config (zod schemas + loader)    │
└──────┬───────────────────┬──────────────────┬──────────────────────┘
       │                   │                  │
┌──────▼───────────────────▼──────────────────▼──────────────────────┐
│  Ports/Drivers: Process • Docker • Kube • FS • Net • Clock • Secret │
└──────────────────────────────────────────────────────────────────────┘
```

SOLID:

- **SRP**: cada comando del dominio en su módulo, contrato propio.
- **OCP**: añadir subcomandos no toca core.
- **LSP**: drivers Docker/Kube/DryRun intercambiables por interfaz.
- **ISP**: cada comando declara las capabilities que necesita.
- **DIP**: dominio depende de interfaces; implementaciones se inyectan en adapter.

## Configuración

### Schema base (Zod)

```ts
export const ModeEnum = z.enum([
  'development-local', 'ci', 'staging',
  'production-isego', 'external-operator', 'audit',
]);

export const BaseConfig = z.object({
  PTI_MODE: ModeEnum,
  PTI_WORKSPACE_ROOT: z.string().min(1),
  PTI_STATE_DIR: z.string().min(1),
  PTI_LOG_DIR: z.string().min(1),
  PTI_AUDIT_LOG: z.string().min(1).optional(),
}).strict();
```

Schemas por módulo (Backend, Relayer, TrusteeRouter, Blockchain-VPN, Ceremonies)
extienden `BaseConfig` y se componen por modo. Validación estricta: campos extra
rechazados, `REPLACE_ME` rechazado salvo `--allow-placeholders` en `config validate`.

### Precedencia

```
flags CLI  >  process env  >  --config file  >  k8s mounted secret/configmap  >  schema defaults
```

`schema defaults` solo para valores no operativos (puertos dev, paths derivados).
Nunca para secretos, RPC URLs, election ids.

### Secretos

- Patrones redacted automáticos: `*_KEY`, `*_SECRET`, `*_TOKEN`, `*_PASSWORD`,
  `DATABASE_URL`, `PRIVATE_KEY`, `*_MNEMONIC`.
- `SecretSource` port: por defecto lee del entorno; implementaciones futuras: SOPS,
  Vault, ESO. El dominio nunca toca `process.env` directo.
- `pti config diff` muestra solo claves cambiadas; nunca valores secretos.
- Secretos en logs y trail siempre redacted (test obligatorio).

## CLI

### Comandos

```bash
# Diagnóstico
pti doctor --mode <mode>
pti config init --mode <mode> --output <file>
pti config validate --mode <mode> --config <file> [--allow-placeholders]
pti config diff --left <a.env> --right <b.env> --redact

# Desarrollo
pti dev start|stop|restart|status|logs|clean <service> --config <file>

# Operación ISEGO
pti ops blockchain prepare-election --config <file> --election-id <id>
pti ops blockchain start-election   --config <file> --election-id <id>
pti ops blockchain stop-election    --config <file> --election-id <id>
pti ops blockchain check-election   --config <file> --election-id <id>
pti ops blockchain archive-election --config <file> --election-id <id> --output <path>
pti ops wireguard generate-configs  --config <file>
pti ops relayer register-chain      --config <file> --chain-ref <ref> --tier <tier>
pti ops relayer reload-registry     --config <file>
pti ops ceremonies start-dkg        --config <file> --portal-election-id <uuid>
pti ops ceremonies open-tally       --config <file> --portal-election-id <uuid>

# Auditoría
pti audit verify-package --package <tar.gz> --signing-pub <pem>
pti audit show-trail --since 7d --format json
```

### Convenciones

- Todo comando: `--help`, `--config`, `--mode`, `--json`, `--dry-run`.
- Exit codes: `0` ok, `2` usage, `3` validation, `4` plan rejected, `5` apply error,
  `6` verify drift.
- Salida humana: `[INFO] [OK] [WARN] [ERROR]` + sección `Plan` antes de `Apply`.
- Salida `--json`: una línea por comando (excepto streams `dev logs`).

## Audit trail

Todo comando con efectos en `production-isego` o `staging` escribe línea JSON:

```json
{
  "ts": "2026-05-06T11:42:03.118Z",
  "actor": {"user": "isego-ops", "host": "ops-jumphost-01"},
  "command": "ops blockchain start-election",
  "mode": "production-isego",
  "config_hash": "sha256:...",
  "plan_hash": "sha256:...",
  "result": "applied",
  "duration_ms": 8421,
  "portal_election_id": "..."
}
```

Destino configurable en `PTI_AUDIT_LOG` (file, stdout, syslog, sink HTTP firmado).
En k8s, sink HTTP escribe al backend interno (P03).

## Estado final esperado

- `pti` se distribuye como binario único firmado por release.
- `npm install && npm run pti -- doctor` es el primer diagnóstico válido.
- Producción no consume `.env` del repo; consume archivos protegidos fuera de
  git o env inyectado por el supervisor. Secret/ConfigMap queda como adapter
  futuro, no dependencia inicial.
- `package.json` no invoca Bash salvo wrappers de compat marcados.
- `DeployContractHandler` y `PublishTallyHandler` consumen dominio TS, no scripts.
- Imagen `pti-tools` empaquetable; un Job en cluster ejecuta operaciones reales con
  config montada.
- CI valida tooling, schemas, ausencia de defaults silenciosos, redaction y exit codes.

## Riesgos

- **Sobreingeniería del CLI**: prohibido oclif/Nest/plugins. `commander` o parser
  propio. Ports/drivers solo donde hay variantes reales.
- **Schemas demasiado estrictos rompen dev**: schema `development-local` admite
  `REPLACE_ME` con `--allow-placeholders` para `config validate`, no para arranque.
- **Audit log silencioso o falsificable**: en `production-isego`, ausencia de
  `PTI_AUDIT_LOG` bloquea el comando; sink HTTP firma o autentica contra backend
  interno (P03).

## Fuera de alcance

- Operator k8s y Jobs reales: ver `P18-K8S-FUTURE`.
- Imágenes y supply chain: ver `P15-RELEASE-SUPPLY-CHAIN`.
- Kit externo P12-CLIENT-KIT: ver `P17-CLIENT-KIT-EXTERNAL`.

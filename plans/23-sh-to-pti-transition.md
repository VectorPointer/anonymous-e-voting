# P23-SH-TO-PTI-TRANSITION — Migración completa de bash a `pti`

| Campo | Valor |
|---|---|
| Tipo | DevEx / producto / distribución / seguridad operativa |
| Alcance | Reemplazo de los `*.sh` operativos por el CLI `pti` y definición de qué se publica al cliente |
| Estado | Fase 0 hecha · Fase 4 hecha (WireGuard) · Fases 1–3 expuestas como `@sh-fallback` tipado |
| Prioridad | P0 — bloquea release pública y rehearsal P22 honesto |
| Depende de | P02 (CLI base), P17 (client kit), P22 (runner localhost), P14 (red premium) |

## Objetivo

Cerrar la transición que P02 declara como dirección y P22 ejercita en localhost:
**la API operativa pública del producto es `pti`. Bash deja de ser API.**

Cada operación que hoy se ejecuta vía `*.sh` queda en uno de estos tres estados,
sin ambigüedad y sin “de transición” perpetuo:

1. **Migrada** a un comando `pti ops <namespace> <action>` que acepta `--config`
   y se comporta igual en `development-local`, `production-isego` y
   `external-operator`. El `.sh` se elimina del repo.
2. **Conservada** explícitamente como shim mínimo (≤ 30 líneas) por una razón
   técnica documentada (root del sistema, herramienta de SO sin equivalente
   sano en Node). El shim se ejecuta vía `pti` y nunca se invoca a mano.
3. **Eliminada sin reemplazo** porque era atajo de desarrollo, no operación.

No hay un cuarto estado. Cualquier `.sh` que sobreviva debe entrar en (2) con
justificación escrita en este plan.

## Por qué ahora

El repositorio está a punto de salir como código abierto al cliente final
(no solo ISEGO). Esto fija el listón:

- El cliente debe poder ejecutar el producto sin entender bash, sin permisos
  de operador interno y sin acceder a paths de ISEGO.
- Lo que se publica tiene que ser **auditable y reducido**: una superficie
  CLI estable, no 40 scripts con `set -euo pipefail` y heredocs.
- Las operaciones sensibles (`production-isego`) tienen que estar gateadas
  por configuración, no por “este script vive en un repo privado”.
- Cada `.sh` extra es código que el cliente puede leer, copiar y ejecutar mal.

## Inventario y disposición

Tabla autoritativa. Si añades un `.sh` nuevo, añade una fila aquí o el commit
falla en `tooling:check`.

### Workspaces de servicio (`<modulo>/dev.sh`, `<modulo>/setup.sh`)

| Archivo | Disposición | Reemplazo |
|---|---|---|
| `Backend/dev.sh`, `CA/dev.sh`, `Frontend/dev.sh`, `Relayer/dev.sh`, `TrusteeRouter/dev.sh`, `Trustees/dev.sh`, `Blockchain/dev.sh`, `Circuit-ZK/dev.sh` | **Migrada** | `pti dev start|stop|restart|status|logs <service>` |
| `*/setup.sh` (todos) | **Eliminada sin reemplazo** | `npm run setup` ya delega en `scripts/setup-workspace.mjs`; los `setup.sh` por módulo son redundantes |
| `Trustees/dkg-bg.sh` | **Migrada** | `pti dev trustees dkg start|stop|status` (interno a `pti dev`) |
| `Trustees/startup.sh`, `Trustees/import-dkg-artifact.sh` | **Migrada** | absorbido por `pti ops ceremonies start-dkg` y un helper `pti ops ceremonies import-dkg-artifact` |

### Orquestador de raíz (`scripts/`)

| Archivo | Disposición | Reemplazo |
|---|---|---|
| `scripts/dev.sh` | **Migrada** | `pti dev` (dispatcher); el wrapper `supervisor.mjs` de P22 desaparece |
| `scripts/clean-all.sh` | **Migrada** | `pti dev clean --yes` |
| `scripts/tooling-check.sh` | **Conservada (shim de CI)** | Es comprobación estática del repo, no operación de producto. Puede pasar a `pti dev tooling-check` o quedarse como hook de CI; no se publica al cliente |
| `scripts/bootstrap-host.sh` | **Conservada (bootstrap de SO)** | Ayuda opcional para instalar paquetes de host con `apt-get` en Debian/Ubuntu. No es API operativa del producto, exige `--dry-run` o `--yes` y queda fuera del binario `pti` porque usa `sudo`/gestor de paquetes del SO |

### Ceremonias

| Archivo | Disposición | Reemplazo |
|---|---|---|
| `DevOps/Ceremonies/isego/start-dkg.sh` | **Migrada** | `pti ops ceremonies start-dkg --config <env>` |
| `DevOps/Ceremonies/isego/open-tally.sh` | **Migrada** | `pti ops ceremonies open-tally --config <env>` |
| `DevOps/Ceremonies/external/join-dkg.sh` | **Migrada** | `pti ops ceremonies join-dkg --config <env>` |
| `DevOps/Ceremonies/external/join-tally.sh` | **Migrada** | `pti ops ceremonies join-tally --config <env>` |
| `DevOps/Ceremonies/localhost-dkg.sh`, `DevOps/Ceremonies/localhost-tally.sh` | **Eliminada sin reemplazo** | El runner P22 invoca directamente `pti ops ceremonies …` con la config local |
| `DevOps/Ceremonies/common/config.sh`, `common/lib.sh` | **Eliminada** | sus funciones quedan en `Shared/cli/` (TS), reutilizables por `pti` |

### Blockchain / red de votación

| Archivo | Disposición | Reemplazo |
|---|---|---|
| `DevOps/Blockchain-VPN/isego/init-isego.sh` | **Migrada** | `pti ops blockchain init-isego` |
| `DevOps/Blockchain-VPN/isego/prepare-election.sh` (391 líneas — el más grande) | **Migrada** | `pti ops blockchain prepare-election` |
| `DevOps/Blockchain-VPN/isego/start-election.sh`, `stop-election.sh`, `archive-election.sh`, `check-election.sh`, `register-relayer-chain.sh` | **Migrada** | `pti ops blockchain start-election|stop-election|archive-election|check-election|register-relayer-chain` |
| `DevOps/Blockchain-VPN/external/{bootstrap-node,start-election,stop-election,archive-election}.sh` | **Migrada** | mismos comandos `pti ops blockchain ...` con `PTI_MODE=external-operator` |
| `DevOps/Blockchain-VPN/localhost-vote-stack.sh`, `localhost-test.sh` | **Eliminada sin reemplazo** | Reemplazado por el step `deploy-chain` de P22, que llama a `pti ops blockchain start-election` con la config local |
| `DevOps/Blockchain-VPN/common/config.sh`, `common/lib.sh` | **Eliminada** | igual que ceremonias |

### WireGuard — caso especial

| Archivo | Disposición | Reemplazo |
|---|---|---|
| `DevOps/Blockchain-VPN/wireguard/generate-wg-configs.sh` | **Migrada (parcial)** | Toda la generación de claves y `.conf` pasa a `pti ops network wireguard generate`. La activación de la interfaz (`wg-quick up`) **no** se reimplementa: queda documentada como `sudo wg-quick up <conf>` o como unit systemd estándar. El `.sh` se elimina; no se conserva shim |

Justificación de no reimplementar `wg-quick`:

- `wg-quick` ya es un script bash mantenido por el proyecto WireGuard; reimplementarlo
  en Node implica clonar lógica de `ip`, `sysctl`, `iptables`/`nftables` y rutas,
  con peor cobertura de plataformas que el upstream.
- Necesita root y modifica el kernel. No queremos ese poder dentro del binario `pti`
  que se distribuye al cliente.
- El cliente externo prefiere instrucciones estándar (`sudo wg-quick up`) que sus
  sysadmins ya conocen, no un wrapper propietario.

Por tanto la regla para WireGuard es:

- `pti ops network wireguard generate --config <env>` produce artefactos
  (`server.conf`, `peer-<n>.conf`, claves) en el directorio de salida indicado.
- `pti ops network wireguard verify --config <env>` comprueba que la interfaz
  está arriba y los peers están alcanzables (lectura, sin side effects).
- Levantar y bajar la interfaz queda fuera del CLI. Se documenta en P14 con
  `wg-quick` o `systemd-networkd`.

Esta es la única excepción justificada del repo. Cualquier futura propuesta de
mantener un `.sh` debe pasar el mismo test (root + herramienta SO ya existente +
sin valor de re-implementar).

## Reglas de clasificación (para futuras incorporaciones)

Un script propuesto puede quedarse como bash **solo si cumple las tres**:

1. Necesita privilegios de root o capacidades del SO (`ip`, `wg-quick`, `mount`).
2. Existe una herramienta upstream estándar de la que el script es un wrapper
   delgado (≤ 30 líneas efectivas, sin lógica de dominio).
3. Reimplementar en Node aumentaría la superficie de ataque del binario que
   distribuimos al cliente.

Si falla cualquiera de las tres → va a `pti`. Sin excepciones.

## Modelo de distribución (open-source vs interno)

El repositorio tendrá dos audiencias y un único árbol de código:

| Audiencia | Qué recibe | Cómo |
|---|---|---|
| **Cliente final (público)** | `pti` CLI completo + modos `development-local`, `external-operator`, `audit` + documentación | Repo público + paquete npm `@pti/cli` (o binario compilado con `bun build --compile`) |
| **Operador externo (empresa/auditor)** | Lo anterior + `client-kit` firmado de P17 con su `external.<role>.env` y `peer-<n>.conf` | Bundle firmado, distribución 1:1 |
| **ISEGO (interno)** | Lo anterior + `ops.isego.env`, secretos de producción, runbook P16 | Repo privado adicional (`pti-isego-pack`) que **solo añade configs**, nunca código |

Consecuencias para el código:

- **Todos los modos viven en el mismo binario.** El gating es por configuración:
  `pti ops blockchain start-election` rechaza ejecutar si `PTI_MODE` no está
  permitido por el comando, no si el binario es “interno”.
- **No hay rama `internal/` ni archivos `.isego.ts`.** Lo que distingue a ISEGO
  es su `*.env` y su material criptográfico, ambos fuera del árbol público.
- **`tooling:check` añade una regla nueva**: ningún archivo del repo público
  puede contener un secreto, host de producción ISEGO, o path absoluto a
  infraestructura interna. La regla es estática y se ejecuta en CI.
- **El cliente nunca ve las migraciones P0 a P0.5**: la primera release pública
  es post-transición. Mientras la transición esté en marcha, el repo permanece
  privado.

## Fases de migración

Cada fase deja el repo en estado verde (tests, `tooling:check`, `pti demo
localhost run`). No se solapan: solo una fase activa a la vez.

### Fase 0 — Andamiaje compartido (1 PR)

Antes de migrar nada concreto.

- Crear `Shared/cli/` con módulos TS reutilizables: `process-runner.ts`,
  `docker.ts`, `wg-keygen.ts`, `confirm-token.ts`, `audit-log.ts`,
  `plan-apply.ts`. Sin lógica de dominio.
- Definir el patrón `pti ops <namespace> <action>` extendiendo el dispatcher
  de P22 (entradas `{ namespace: true, file }`) a `ops/`, `dev/`, `network/`.
- Esqueleto de `Shared/cli/plan-apply.ts`: `Plan { steps, hashes } → confirm
  → Apply → audit-append`. Todos los comandos `pti ops` deben usarlo.

### Fase 1 — `pti dev` (reemplaza `scripts/dev.sh` y `*/dev.sh`)

- Implementar `pti dev start|stop|restart|status|logs <service>` y
  `pti dev clean --yes`.
- Cada servicio expone un `<Modulo>/dev.config.ts` con `start()`, `stop()`,
  `status()`. `pti dev` carga ese módulo; ya no llama a `<Modulo>/dev.sh`.
- Eliminar `scripts/dev.sh`, `scripts/clean-all.sh`, los `<Modulo>/dev.sh`,
  los `<Modulo>/setup.sh`, `Trustees/dkg-bg.sh`, `Trustees/startup.sh`.
- En P22, eliminar `lib/supervisor.mjs` y reescribir el step `start-services`
  para invocar `pti dev start <service>` directamente.
- npm scripts del root (`backend:start`, `relayer:start`, …) se reducen a
  redirecciones a `pti dev`.

DoD Fase 1: `npm run pti -- demo localhost run --scenario happy-path` arranca
servicios sin tocar bash.

### Fase 2 — `pti ops ceremonies` (DKG y tally)

- Portar `start-dkg.sh`, `open-tally.sh`, `join-dkg.sh`, `join-tally.sh` a
  `pti ops ceremonies start-dkg|open-tally|join-dkg|join-tally`.
- Lógica de coordinación entre trustees pasa a `Shared/cli/ceremonies/`.
- Plan/apply: `pti ops ceremonies start-dkg --config production-isego.env`
  imprime el plan (qué trustees, threshold, deadline) y exige
  `--confirm-election-id <uuid>` antes de aplicar.
- Eliminar `DevOps/Ceremonies/{isego,external,common,localhost-*}`.
- Steps `dkg` y `tally` en P22 quedan sin marca `@sh-fallback`.

DoD Fase 2: ningún archivo bajo `DevOps/Ceremonies/` excepto un README que
apunta a `pti ops ceremonies --help`.

### Fase 3 — `pti ops blockchain` (red de votación)

La fase más grande (~1700 líneas de bash). Subdividir por orden de
dependencias:

1. `register-relayer-chain` (más pequeño, sin estado complejo).
2. `prepare-election` (391 líneas — generación de genesis, allowlist,
   contratos). Mover plantillas QBFT a `Shared/cli/blockchain/genesis/`.
3. `start-election` / `stop-election` / `archive-election` / `check-election`.
4. `init-isego` y `bootstrap-node` (external) — instalación inicial, menos
   recurrente.

Cada subcomando `pti ops blockchain <action>` recibe `--config <env>`.
Los `*.env` controlan totalmente el comportamiento: no hay condicional sobre
hostname, usuario o ruta dentro del código.

`localhost-vote-stack.sh` y `localhost-test.sh` se borran al terminar (3); el
step `deploy-chain` de P22 invoca `pti ops blockchain start-election` con la
config local. El step `create-election` y `close-election` también pasan a
`pti ops blockchain prepare-election`/`stop-election` y dejan de hacer `curl`
directo al Backend.

DoD Fase 3: ningún `.sh` bajo `DevOps/Blockchain-VPN/` excepto `wireguard/`
(siguiente fase) y un README.

### Fase 4 — `pti ops network wireguard generate` (parcial)

- Implementar generación de claves (`x25519`, vía `Shared/cli/wg-keygen.ts`
  basado en `node:crypto` + el binario `wg` si está disponible) y emisión de
  `*.conf`.
- `pti ops network wireguard verify` para diagnóstico (`wg show`, lectura).
- Eliminar `DevOps/Blockchain-VPN/wireguard/generate-wg-configs.sh`.
- Documentar en P14 que `wg-quick up/down` y la unit systemd son
  responsabilidad del operador, no del CLI.

DoD Fase 4: el directorio `DevOps/Blockchain-VPN/wireguard/` contiene solo
plantillas `.conf.tpl` y un README; ningún ejecutable.

### Fase 5 — Limpieza, empaquetado y publicación

- `tooling:check` añade reglas:
  - prohibido cualquier `.sh` nuevo fuera de `scripts/tooling-check.sh` y de
    los shims explícitamente listados en este plan.
  - prohibido referenciar paths o hostnames internos de ISEGO en el árbol
    público.
- Compilar `pti` como binario único (`bun build --compile` o `esbuild`
  + `pkg`/`nexe`) y publicarlo en releases del repo.
- Publicar `@pti/cli` en npm.
- Marcar el tag `v1.0.0-public` y abrir el repo a clientes.

DoD Fase 5: un cliente nuevo clona el repo público, ejecuta
`npm i -g @pti/cli && pti demo localhost run --scenario happy-path`, y
tiene una elección end-to-end sin tocar bash ni leer un `.sh`.

## Especificación de comandos clave

Resumen de superficie pública post-transición. Detalles completos por comando
viven en P02 (schema de flags, exit codes, audit fields).

```
pti dev <action> <service>
pti dev clean --yes
pti dev tooling-check                     # opcional, ver scripts/tooling-check.sh

pti ops blockchain init-isego             --config <env> --confirm-cluster <token>
pti ops blockchain prepare-election       --config <env> --confirm-election-id <uuid>
pti ops blockchain start-election         --config <env> --confirm-election-id <uuid>
pti ops blockchain stop-election          --config <env> --confirm-election-id <uuid>
pti ops blockchain archive-election       --config <env> --confirm-election-id <uuid>
pti ops blockchain check-election         --config <env>
pti ops blockchain register-relayer-chain --config <env>
pti ops blockchain bootstrap-node         --config <env>   # external

pti ops ceremonies start-dkg              --config <env> --confirm-election-id <uuid>
pti ops ceremonies open-tally             --config <env> --confirm-election-id <uuid>
pti ops ceremonies join-dkg               --config <env>
pti ops ceremonies join-tally             --config <env>
pti ops ceremonies import-dkg-artifact    --config <env> --file <path>

pti ops network wireguard generate        --config <env> --out <dir>
pti ops network wireguard verify          --config <env>

pti demo localhost <…>                    # ya definido en P22
pti config <…>                            # ya definido en P02
pti audit <…>                             # ya definido en P02 / P06
pti doctor                                # ya existe
```

Reglas comunes:

- Todo `pti ops` exige `--config <archivo>` explícito. No hay autodetección.
- Toda operación destructiva en `production-isego` exige un
  `--confirm-<recurso> <token>` derivado del recurso (P02 §6).
- Toda operación con efectos imprime `Plan` y pide confirmación tipada salvo
  `--apply --no-prompt` (solo CI).
- Toda operación apela a `audit-append` con los campos definidos en P06.
- Los exit codes son los de P02: `0/2/3/4/5/6`.

## Compatibilidad con k8s y automatización (referencia a P18)

Esta migración no es un fin en sí — habilita los caminos descritos en P18
(k8s-future) y permite que el Backend exponga operaciones a la UI:

- **Core sin I/O directo.** Toda la lógica que sale de un `.sh` aterriza en
  `Shared/cli/` y solo usa los puertos `Process`/`Docker`/`Kube`/`FS`/`Net`
  definidos por P02. No se importa `node:child_process` ni `dockerode`
  directamente desde el dominio.
- **Mismo Plan, distinto adapter.** Cada `pti ops <…>` admite `--emit-job`
  para serializar su `Plan` como `Job` de k8s usando la imagen `pti` y los
  mismos `--confirm-<resource>`. Test contractual: el audit record producido
  por la ejecución local y por el `Job` en `kind` debe ser idéntico.
- **Frontend → Backend → core.** El frontend nunca invoca `pti`. El Backend
  añade `Backend/src/modules/operations/` que importa `Shared/cli/` y expone
  endpoints autenticados (RBAC) que para operaciones largas/destructivas
  encolan un `Job` de k8s y para lecturas ejecutan el core en proceso.
- **Sincronización P18 ↔ P23.** Cada comando que cierra una fase en P23
  añade su test de `Job` k8s en P18 al mismo tiempo. P23 no se da por
  completo hasta que sus comandos pasan ambos modos.

El detalle del modelo de Jobs, RBAC y schedulers vive en P18; aquí solo se
fija la regla que habilita ambos: **dominio puro + adapters intercambiables**.

## Compatibilidad durante la transición

- Mientras una fase esté abierta, los `.sh` que aún no han migrado se invocan
  **solo** desde el step P22 correspondiente (marcado `@sh-fallback`) o desde
  el runbook P16. Ningún npm script nuevo debe ejecutar bash directamente.
- Al cerrar cada fase, se elimina el `.sh` y se quita la marca `@sh-fallback`
  del step. Si una fase queda parcial, el `.sh` no se borra hasta que el
  comando `pti` lo cubre 1:1.
- El árbol no soporta dos caminos para la misma operación más de una semana.
  Si una migración no acaba en una semana, se revierte el comando `pti`
  (no el `.sh`) para evitar el solape.

## Estrategia de pruebas

- **P22 happy-path** se ejecuta en CI tras cada PR de la transición. Si falla,
  la fase no avanza.
- **Test contractual por comando**: cada `pti ops <ns> <action>` tiene un test
  golden de su `Plan` para una config fixture. Cualquier cambio de plan
  requiere actualizar el golden y revisar a mano.
- **Test de paridad bash↔pti**: durante la transición, un test ejecuta el
  `.sh` y el `pti` equivalentes con la misma config en una sandbox docker y
  compara artefactos producidos (genesis hash, addresses desplegadas, etc.).
  El test se borra el día que el `.sh` se borra.
- **Auditoría de superficie pública**: un test estático lista todos los
  archivos del repo y falla si hay un `.sh` no incluido en este plan.

## Definition of Done global

- Cero archivos `.sh` operativos en el repo público, salvo
  `scripts/tooling-check.sh` (CI estático), `scripts/bootstrap-host.sh`
  (bootstrap opcional de SO) y los shims explícitamente documentados en el
  inventario (hoy: ninguno).
- `pti --help` lista todos los comandos definidos arriba; cada uno tiene
  `--help` con flags, exit codes y ejemplo.
- `pti demo localhost run --scenario happy-path` funciona en una máquina
  limpia tras `npm i -g @pti/cli`.
- Un operador externo puede correr una elección recibiendo solo el
  `client-kit` firmado de P17 — no necesita acceso al repo, ni a un `.sh`.
- ISEGO opera producción con `pti ops <…> --config ops.isego.env`, sin
  ejecutar bash a mano. El runbook P16 referencia comandos `pti`, no `.sh`.
- `tooling:check` impone que cualquier `.sh` nuevo sea rechazado.
- Repo público tiene tag `v1.0.0-public` y release con binarios firmados.

## Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Deriva entre `.sh` y `pti` durante la transición | Test de paridad bash↔pti en CI; ventana máxima de 1 semana por comando |
| `prepare-election.sh` (391 líneas) tiene casos no documentados | Antes de borrar, ejecutar el test de paridad sobre fixtures históricos |
| WireGuard: `wg` binario ausente en máquinas de cliente | `pti doctor` valida `wg` y `wg-quick`; el comando `generate` puede usar `node:crypto` directamente para claves si `wg` falta |
| Cliente externo encuentra que un comando `pti ops` requiere root y le sorprende | `pti doctor --mode external-operator` enumera prerequisitos; cada `pti ops` documenta sus capabilities |
| Re-implementar lógica de dominio bash con bugs nuevos | Plan/apply imprime artefactos; cada apply queda en audit log y se puede comparar contra runs históricos |

## Acceptance commands

```bash
# fase 1
npm run pti -- dev start backend
npm run pti -- dev stop backend

# fase 2
npm run pti -- ops ceremonies start-dkg --config .local/demo/<id>/config/development.env --confirm-election-id <uuid> --dry-run

# fase 3
npm run pti -- ops blockchain prepare-election --config .local/demo/<id>/config/development.env --confirm-election-id <uuid> --dry-run

# fase 4
npm run pti -- ops network wireguard generate --config .local/demo/<id>/config/development.env --out /tmp/wg-out

# global
npm run pti -- demo localhost run --scenario happy-path
npm run tooling:check
find . -name '*.sh' -not -path './node_modules/*' -not -path './.git/*'
# debe imprimir solo scripts/tooling-check.sh, scripts/bootstrap-host.sh y shims documentados mientras la transición siga abierta
```

## Implementation order

1. Fase 0 — andamiaje (`Shared/cli/`, dispatcher `ops`/`dev`/`network`,
   `plan-apply`).
2. Fase 1 — `pti dev` (incluye reescritura del step `start-services` de P22).
3. Fase 2 — `pti ops ceremonies` (DKG → tally → external joiners).
4. Fase 3 — `pti ops blockchain` por subcomando, en orden de dependencia
   (`register-relayer-chain` → `prepare-election` → `start/stop/archive/check`
   → `init-isego` / `bootstrap-node`).
5. Fase 4 — `pti ops network wireguard generate` + `verify`.
6. Fase 5 — empaquetado, publicación, tag `v1.0.0-public`.

Cada fase es un PR (o serie corta) que termina con su DoD verde.

## Estado actual

| Pieza | Estado | Notas |
|---|---|---|
| `Shared/cli/` | hecho | TS estricto + `noUncheckedIndexedAccess`; `tsc --noEmit` en verde |
| `core/{mode,errors,plan,audit,confirm,env-file}` | hecho | puro, sin I/O |
| `ports/{fs,process,clock,logger,audit-writer}` | hecho | interfaces para DIP |
| `adapters/*-node` | hecho | una implementación local por puerto |
| `runtime/op-runner` | hecho | plan/apply/audit/confirm/mode-gate uniforme; usado por todos los `pti ops` |
| `domain/wireguard` | **migración completa** | sin `.sh`; `generate-wg-configs.sh` eliminado |
| `pti dev` | superficie hecha | wraps `<Module>/dev.sh` (Fase 1 pendiente del port real) |
| `pti ops blockchain` × 8 | superficie hecha | wrappers `shFallbackOp(...)` sobre los `.sh` existentes |
| `pti ops ceremonies` × 5 | superficie hecha | idem |
| Audit log unificado | hecho | `.local/audit/pti-ops.log` (JSON-lines) |
| Mode gating + confirm tokens | hecho | tipado, exit codes consistentes con P02 |

Archivos `.sh` operativos restantes: 44 (todos detrás de un comando `pti` con
`@sh-fallback` visible en el plan; ninguno se invoca a mano).

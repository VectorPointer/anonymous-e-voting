# Localhost Demo Runbook

| Campo | Valor |
|---|---|
| Audiencia | desarrollo / soporte |
| Severidad | rutina |
| Tiempo estimado | 10-30m, según instalación previa |
| Propietario | equipo PTI |
| Última prueba | pendiente |

Runbook para ejecutar una demo local no interactiva desde un ordenador de desarrollo.
El flujo usa el CLI `pti` y deja el estado de cada ejecución en `.local/demo/<run-id>/`.

## Prerrequisitos

- Node.js con la versión indicada por `.nvmrc`.
- `npm`, `jq`, `curl` y `openssl` en `PATH`.
- Docker Engine arrancado y accesible para el usuario actual.
- Dependencias del workspace instaladas con `npm run setup`.
- Puertos locales libres: `3000`, `8545`, `30301`–`30306`.

Parte de `docs/runbooks/development.md` en una máquina limpia. Las postcondiciones
mínimas antes de esta demo son:

```bash
docker info
docker image inspect postgres:17-alpine
npm run setup:smoke
```

## Validación Previa

Valida la máquina antes de lanzar cualquier paso:

```bash
npm run pti -- demo localhost doctor --scenario happy-path
```

`doctor` no tiene efectos secundarios: solo comprueba Node, CLI tools, Docker,
dependencias de workspace, el escenario y que los puertos estén libres.

**Si `doctor` informa `docker: daemon not reachable`**, no lo soluciones
arrancando comandos sueltos. Vuelve al bootstrap de host y abre una nueva
sesión si se ha actualizado el grupo `docker`:

```bash
scripts/bootstrap-host.sh --dry-run
scripts/bootstrap-host.sh --yes
# Cierra la sesión y vuelve a entrar antes de continuar.
```

**Si Docker falla descargando capas desde `cloudflarestorage.com`**, no
cambies ninguna URL. Docker Hub puede redirigir capas a endpoints firmados de
Cloudflare R2. La corrección es resolver conectividad, proxy o mirror de Docker
en la VM y volver a ejecutar el bootstrap hasta que pase:

```bash
docker image inspect postgres:17-alpine
```

**Si faltan dependencias del workspace**:

```bash
npm run setup
```

## Demo Completa No Interactiva

Ejecuta el flujo completo de principio a fin, incluyendo tally y archivado:

```bash
npm run pti -- demo localhost run --scenario happy-path
```

La secuencia de pasos ejecutada es:

```
start-services → create-election → dkg → seed-voters → freeze-census →
deploy-chain → cast-vote → close-election → tally → archive
```

Cada paso es verificado justo antes de ejecutarse para que los prerequisitos
puedan leer el estado escrito por pasos anteriores (por ejemplo, el `electionId`
generado por `create-election`).

La salida imprime el `runId` al inicio. Logs y artefactos quedan en:

```
.local/demo/<run-id>/logs/<step>.log
.local/demo/<run-id>/artifacts/
.local/demo/<run-id>/run-manifest.json
```

Para salida parseable por automatizaciones:

```bash
npm run pti -- demo localhost run --scenario happy-path --json
```

## Si Algo Falla

Cuando un paso falla, el CLI imprime:

- El mensaje de error.
- La ruta del fichero de log del paso.
- El comando exacto para reanudarlo.

Ejemplo de salida al fallar `dkg`:

```
[ERROR] step dkg failed: ...
[ERROR] log: .local/demo/20260510-141523-a3f2/logs/dkg.log
[ERROR] resume: npm run pti -- demo localhost dkg --run-id 20260510-141523-a3f2
```

Consulta el estado completo del run:

```bash
npm run pti -- demo localhost status --run-id <run-id>
```

Reanuda desde el paso fallido con el comando impreso, o ejecuta el siguiente
paso manualmente:

```bash
npm run pti -- demo localhost dkg --run-id <run-id>
```

## Ejecución Paso a Paso

Para controlar exactamente qué pasos se ejecutan, usa `prepare` para crear
el run y luego invoca cada paso por separado. Útil para parar antes de
`archive` o para depurar un paso concreto.

```bash
export RUN_ID="localhost-$(date +%Y%m%d%H%M%S)"

npm run pti -- demo localhost prepare \
  --scenario happy-path \
  --run-id "$RUN_ID"

npm run pti -- demo localhost start-services  --run-id "$RUN_ID"
npm run pti -- demo localhost create-election --run-id "$RUN_ID"
npm run pti -- demo localhost dkg             --run-id "$RUN_ID"
npm run pti -- demo localhost seed-voters     --run-id "$RUN_ID"
npm run pti -- demo localhost freeze-census   --run-id "$RUN_ID"
npm run pti -- demo localhost deploy-chain    --run-id "$RUN_ID"
npm run pti -- demo localhost cast-vote       --run-id "$RUN_ID"
npm run pti -- demo localhost close-election  --run-id "$RUN_ID"
npm run pti -- demo localhost tally           --run-id "$RUN_ID"
```

Omite `archive` para dejar artefactos intermedios sin copiar.
Puedes parar en cualquier punto y reanudar en el siguiente paso más tarde.

## Limpieza

Para el servicio y elimina el directorio del run:

```bash
npm run pti -- demo localhost clean --run-id <run-id> --yes
```

La limpieza es destructiva solo dentro de `.local/demo/<run-id>/` y para los
procesos asociados a ese run. No afecta a otros runs.

## Escenarios

Los escenarios disponibles viven en `config/scenarios/localhost/`:

| Escenario | Descripción |
|---|---|
| `happy-path` | Flujo principal completo de la demo local. |
| `tally-only` | Mismos fixtures mínimos para ensayar solo el tramo de tally. |
| `relayer-restart` | Valida recuperación ante reinicio del relayer. |

Para usar otro escenario:

```bash
npm run pti -- demo localhost run --scenario tally-only
```

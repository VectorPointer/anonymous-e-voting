# P27-BESU-LIFECYCLE-STORAGE - Ciclo de vida y storage de Besu por eleccion

| Campo | Valor |
|---|---|
| Tipo | Arquitectura / runtime / DevOps / fiabilidad operativa |
| Alcance | `Blockchain/Blockchain-VPN`, `Blockchain/Relayer`, `Shared/cli`, `Backend`, `scripts/pti`, runbooks |
| Estado | Proposed |
| Prioridad | P0 antes de demo publica honesta y antes de operar elecciones reales |
| Relacionado | P06, P08, P13, P14, P22, P24, P26 |

## Objetivo

Convertir la red Besu por eleccion en un runtime SaaS operable, con ciclo de vida
explicito, storage persistente controlado, parada segura despues del cierre y sin
un nodo `bootnode` dedicado cuando no aporta valor arquitectonico.

El resultado final debe permitir operar una eleccion premium sin procesos vivos
innecesarios, sin crecimiento indefinido de chaindata, sin perdida de votos ante
cierres/reintentos y con auditabilidad completa de cada transicion operacional.

## Diagnostico

- El `bootnode` actual no es el parametro `bootnodes` de Besu. Es un contenedor
  Besu adicional, no validador y sin RPC, incluido en `static-nodes.json` como
  peer estable.
- El peering real ya es determinista: `discovery-enabled=false` y
  `static-nodes-file=/opt/besu/data/static-nodes.json`.
- La cadena no esta disenada explicitamente para RAM: los contenedores montan
  `/opt/besu/data` sobre un directorio del host. El riesgo real es que el storage
  no esta formalizado como contrato operativo SaaS y puede crecer sin politica
  clara.
- La produccion de bloques vacios puede crecer indefinidamente si la red queda
  viva despues de cerrar la eleccion.
- `close-election` en el Backend solo mueve la eleccion a `TALLYING`; no modela
  el lifecycle de la chain.
- El tally necesita leer la cadena despues de cerrar votacion, por lo que parar
  todo Besu inmediatamente al primer close puede romper el flujo.
- El runner local llama a `stop-election` durante `archive`, pero eso es DevEx,
  no una garantia de producto SaaS.
- P13 ya define pausa/hot reload de `chainRef`; P24 ya define operaciones
  declarativas `Plan/apply`. Este plan debe integrarse con ambos en lugar de
  crear un camino paralelo.

## Decisiones Arquitectonicas

1. **Eliminar el rol `bootnode` dedicado.** La red premium usa
   `static-nodes.json`; no se usa discovery dinamico ni el parametro `bootnodes`.

2. **Mantener peering determinista.** Todos los nodos Besu conocen a los demas
   nodos necesarios mediante `static-nodes.json` generado por eleccion.

3. **Separar lifecycle de eleccion y lifecycle de chain.** `VOTING`, `TALLYING`
   y `CLOSED` son estados de producto; `RUNNING`, `READ_ONLY`, `ARCHIVED` y
   `STOPPED` son estados operativos de infraestructura.

4. **No parar Besu completo al primer close.** Al cerrar votacion se debe dejar
   de aceptar/escribir votos y drenar el Relayer, pero mantener RPC legible hasta
   que el tally haya terminado y el archive este verificado.

5. **Backend no ejecuta Docker ni procesos del host.** Backend emite eventos o
   jobs operativos; un worker/operador `pti` aplica planes con drivers.

6. **Storage persistente es obligatorio.** Besu no puede usar tmpfs, directorios
   temporales, volumenes anonimos ni rutas no auditables en modos no dev.

7. **Archive antes de stop destructivo o purge.** Parar contenedores es seguro;
   borrar chaindata solo es valido tras archive verificado y politica de
   retencion.

8. **Idempotencia por defecto.** Cualquier paso puede repetirse sin corromper
   estado ni duplicar efectos.

9. **Todo cambio operativo pasa por `Plan`.** Los comandos `pti ops blockchain`
   producen un plan serializable antes de ejecutar side effects.

## Modelo Objetivo

### Topologia Besu

La topologia objetivo para el perfil premium inicial queda:

```text
rpc
validator-isego-1
validator-isego-2
validator-empresa
validator-auditora
```

Reglas:

- `rpc` no valida y expone JSON-RPC solo dentro de la VPN o loopback dev.
- Los validadores no exponen RPC.
- No existe contenedor `bootnode`.
- `static-nodes.json` incluye los enodes necesarios para que `rpc` y validadores
  formen la red sin discovery dinamico.
- `discovery-enabled=false` se mantiene.
- `nat-method="NONE"` se mantiene mientras el runtime use WireGuard/host network.

### Layout De Storage

Storage canonico por modo:

```text
<BESU_BASE_DATA_DIR>/
  chains/
    <chainRef>/
      manifest.json
      genesis.json
      static-nodes.json
      rpc/
      validator-isego-1/
      validator-isego-2/
      validator-empresa/
      validator-auditora/
      logs/
      archives/
```

Reglas:

- En `production-isego` y `external-operator`, `BESU_BASE_DATA_DIR` debe ser ruta
  absoluta y persistente.
- En produccion se rechazan `/tmp`, `/var/tmp`, rutas bajo el repo y mounts tmpfs.
- En `development-local` se permite `.local/demo/<run-id>/state` o
  `XDG_STATE_HOME`, pero siempre como bind mount explicito.
- Cada contenedor monta exactamente su subdirectorio de nodo.
- Los logs de Docker deben tener rotacion configurada.
- El plan debe declarar espacio libre minimo requerido antes de arrancar.

### Estados Operativos De Chain

```text
PREPARED
RUNNING
VOTING_CLOSED_READ_ONLY
TALLY_COMPLETED
ARCHIVED
STOPPED
PURGED
```

Significado:

- `PREPARED`: genesis, static nodes, configs y manifiestos generados; no hay
  contenedores obligatoriamente vivos.
- `RUNNING`: red activa y Relayer autorizado a escribir votos.
- `VOTING_CLOSED_READ_ONLY`: no se aceptan nuevos votos; Relayer drenado o
  drenando; RPC sigue disponible para tally y verificacion.
- `TALLY_COMPLETED`: tally importado y Backend en `CLOSED` o listo para publicar.
- `ARCHIVED`: logs, manifests, ultimo bloque y chaindata minima requerida han
  sido empaquetados y verificados.
- `STOPPED`: no quedan contenedores Besu vivos para esa `chainRef`.
- `PURGED`: chaindata local eliminada segun politica de retencion; archive se
  conserva.

### Mapeo Con Estados De Eleccion

| Estado Backend | Estado chain esperado | Escritura on-chain | Lectura RPC |
|---|---|---|---|
| `SETUP` / `REGISTRATION` | `PREPARED` o no existente | No | Opcional |
| `VOTING` | `RUNNING` | Si | Si |
| `TALLYING` | `VOTING_CLOSED_READ_ONLY` | No, salvo drain controlado | Si |
| `CLOSED` | `TALLY_COMPLETED` -> `ARCHIVED` -> `STOPPED` | No | Solo hasta archive |
| archivada/purgada | `ARCHIVED` / `PURGED` | No | No |

## API Operativa Objetivo

```bash
pti ops blockchain prepare-election       --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain start-election         --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain close-election-chain   --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain finalize-election-chain --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain archive-election       --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain stop-election          --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain purge-election         --config <env> --confirm-election-id <portalElectionId> --retention-policy <policy>
```

Semantica:

- `close-election-chain`: cierra escritura on-chain, pausa `chainRef`, drena
  Relayer y deja RPC legible.
- `finalize-election-chain`: verifica que la eleccion ya no necesita RPC,
  ejecuta archive y para contenedores.
- `stop-election`: operacion infra explicita; no sustituye a `close-election-chain`.
- `purge-election`: solo elimina chaindata tras archive verificado.

Todos los comandos aceptan `--dry-run` y producen `Plan` antes de ejecutar.

## Cambios Requeridos

### `Blockchain/Blockchain-VPN`

- Eliminar `bootnode` de los roles generados en `prepare-election.sh` y futuros
  builders TS.
- Eliminar `config-bootnode.toml` del flujo objetivo.
- Generar `static-nodes.json` sin `bootnode` y con peering suficiente entre `rpc`
  y validadores.
- Ajustar `start-election.sh`, `stop-election.sh`, `archive-election.sh` y sus
  equivalentes TS para iterar solo roles canonicos.
- Cambiar documentacion de parametros para dejar claro que no existe bootnode
  dedicado y que `bootnodes` de Besu sigue sin usarse.
- Configurar limites Docker: memoria, restart policy, log max size y log max file
  desde config tipada.
- Validar que los bind mounts apuntan al layout canonico de chain.

### `Shared/cli`

- Extender `BlockchainConfig` con:
  - `besuStorageRoot`
  - `chainDataRetentionPolicy`
  - `minFreeDiskBytes`
  - `dockerMemoryLimit`
  - `dockerLogMaxSize`
  - `dockerLogMaxFile`
  - `emptyBlockPeriodSeconds` opcional
- Anadir plan builders:
  - `close-election-chain.plan.ts`
  - `finalize-election-chain.plan.ts`
  - `purge-election.plan.ts`
- Refinar `prepare-election.plan.ts` y `start-election.plan.ts` para declarar
  roles canonicos sin `bootnode`.
- Refinar `archive-election.plan.ts` para incluir ultimo bloque, logs, manifests,
  checksums y firma del paquete.
- Refinar `check-election.plan.ts` para leer estado operativo de chain, tamano de
  chaindata y estado del Relayer.

### `Blockchain/Relayer`

- Usar el mecanismo P13 para pausar `chainRef` cuando se cierre votacion.
- Drenar outbox pendiente antes de declarar la chain en modo read-only.
- Rechazar nuevos votos si la eleccion no esta en `VOTING` o si `chainRef` esta
  pausada.
- Exponer estado de drain:
  - pending intents
  - broadcasting attempts
  - confirmed count
  - failed permanent count
- Emitir audit log para `chain.paused`, `chain.drained`, `chain.disabled` y
  `chain.finalized`.

### `Backend`

- Mantener transiciones de producto (`VOTING`, `TALLYING`, `CLOSED`) separadas
  de operaciones Docker/infra.
- Emitir evento o job operativo al cerrar votacion:
  `election.voting.closed`.
- Emitir evento o job operativo al importar tally/cerrar resultados:
  `election.closed`.
- Persistir estado operativo de chain o exponerlo desde un servicio operacional,
  sin duplicar `onChainState` de P26.
- No ejecutar `docker`, `pti` ni scripts desde requests HTTP del Backend.

### `scripts/pti` Y Demo Local

- `close-election` del runner local debe llamar al cierre Backend y despues a
  `pti ops blockchain close-election-chain` cuando exista.
- `archive` debe migrar de `stop-election` directo a
  `finalize-election-chain`.
- El manifest local debe registrar `chainLifecycle` con estado y timestamps.
- `clean` puede seguir parando procesos como salvaguarda dev, pero no debe ser el
  mecanismo normal de lifecycle.

## Fases

### Fase 0 - Contratos Y Pruebas De Seguridad

Acciones:

- Definir tipos `ChainLifecycleState` y `ChainRuntimeSummary`.
- Definir invariantes de idempotencia por comando.
- Anadir tests de plan JSON-serializable para nuevos comandos.
- Anadir check que falle si nuevos roles Besu usan `bootnode` salvo en docs de
  migracion.

DoD:

- Los planes nuevos existen en dry-run.
- El modelo de estados esta documentado.
- No hay side effects en construccion de planes.

### Fase 1 - Eliminar Bootnode Dedicado

Acciones:

- Cambiar generacion de artifacts para cinco roles canonicos.
- Regenerar `static-nodes.json` sin `bootnode`.
- Ajustar start/stop/archive/check.
- Actualizar README y parametros.

DoD:

- Demo local produce bloques sin contenedor `bootnode`.
- `net_peerCount` demuestra peering suficiente.
- Tally sigue leyendo votos desde RPC.
- No quedan dependencias runtime del rol `bootnode`.

### Fase 2 - Storage Persistente Y Cuotas Operativas

Acciones:

- Canonizar layout `chains/<chainRef>/...`.
- Validar rutas peligrosas por modo.
- Configurar log rotation y limites Docker.
- Anadir metricas/checks de tamano de chaindata.
- Evaluar `QBFT_EMPTY_BLOCK_PERIOD_SECONDS`; activarlo solo si mantiene
  compatibilidad y estabilidad en Besu usado por el repo.

DoD:

- Besu no arranca en produccion con storage temporal o no absoluto.
- `check-election` reporta storage y ultimo bloque.
- Los logs no crecen sin rotacion.

### Fase 3 - Cierre Read-Only De Chain

Acciones:

- Implementar `close-election-chain`.
- Pausar `chainRef` en Relayer.
- Drenar outbox y esperar confirmaciones requeridas.
- Mantener RPC vivo para tally.
- Registrar audit log.

DoD:

- Cerrar votacion no pierde votos pendientes.
- Nuevos votos son rechazados despues del close.
- Tally funciona despues del close.
- Reejecutar `close-election-chain` es seguro.

### Fase 4 - Finalizacion, Archive Y Stop

Acciones:

- Implementar `finalize-election-chain`.
- Verificar que Backend esta en `CLOSED` o que tally importado ya no requiere RPC.
- Ejecutar archive con checksums y firma si hay clave.
- Parar todos los contenedores de la chain.
- Persistir resultado operativo.

DoD:

- Eleccion cerrada termina sin contenedores Besu vivos.
- Archive contiene manifests, genesis, static nodes, logs, ultimo bloque y
  checksums.
- Reejecutar finalize no duplica ni corrompe archivos.

### Fase 5 - Worker SaaS De Lifecycle

Acciones:

- Crear worker operacional que consuma eventos/jobs del Backend.
- El worker ejecuta planes `pti` o llama al dominio `Shared/cli` con driver
  inyectado.
- Configurar reintentos con backoff e idempotencia.
- Registrar audit log por cada transicion.

DoD:

- Backend no ejecuta infraestructura directamente.
- Un cierre desde UI termina propagando lifecycle de chain sin intervencion manual.
- Fallos intermedios quedan recuperables por reintento o comando manual.

### Fase 6 - Retencion Y Purge

Acciones:

- Implementar `purge-election` con politica explicita.
- Validar que existe archive verificado antes de borrar chaindata.
- Bloquear purge si hay jobs pendientes, tally incompleto o disputa abierta.
- Documentar politicas por entorno.

DoD:

- No se borra chaindata sin archive verificado.
- `purge` solo elimina paths bajo `BESU_BASE_DATA_DIR/chains/<chainRef>`.
- P08 queda alineado con retencion operativa blockchain.

## Invariantes

```text
Backend close to TALLYING      => no implica stop completo de Besu
Backend CLOSED                 => chain debe poder finalizar y pararse
Relayer paused                 => no acepta nuevos votos para chainRef
Relayer drained                => no hay pending/broadcasting sin resolver
Archive verified              => requisito previo para purge
static-nodes.json              => fuente canonica de peering
bootnode role                  => no existe en runtime objetivo
BESU_BASE_DATA_DIR production  => persistente, absoluto, no temporal
```

## Matriz De Validacion

| Area | Validacion minima |
|---|---|
| Topologia | Red local sin `bootnode`, peers conectados, bloques producidos |
| Storage | Rechazo de `/tmp`, tmpfs y rutas no absolutas en produccion |
| Relayer | Pausa de `chainRef`, drain de outbox, no perdida de votos |
| Close | `close-election-chain` idempotente y mantiene RPC legible |
| Finalize | Archive verificado y stop completo tras `CLOSED` |
| Purge | Solo tras archive y dentro del path permitido |
| Plan | `JSON.parse(JSON.stringify(plan))` conserva el plan |
| Docs | Runbooks explican close, finalize, archive, stop y purge |

## Riesgos Y Mitigaciones

- **Quitar bootnode reduce conectividad inicial.** Mitigacion: `static-nodes.json`
  debe incluir peers suficientes entre `rpc` y validadores; validar con
  `net_peerCount` y produccion de bloques.
- **Parar demasiado pronto rompe tally.** Mitigacion: estado intermedio
  `VOTING_CLOSED_READ_ONLY`; RPC vive hasta finalize.
- **Votos pendientes al close.** Mitigacion: drain obligatorio del Relayer y
  confirmaciones antes de read-only completo.
- **Crecimiento de disco.** Mitigacion: empty blocks parametrizable, stop tras
  CLOSED, metricas de chaindata, archive y purge con retencion.
- **Backend acoplado a infraestructura.** Mitigacion: eventos/jobs + worker
  operativo; Backend no ejecuta Docker.
- **Borrado accidental.** Mitigacion: purge allowlist por path, archive requerido
  e idempotencia.

## Fuera De Alcance

- Meter Besu en Kubernetes. Sigue siendo scope de P18.
- Redisenar consenso QBFT o cambiar a otra blockchain.
- Cambiar contratos de voto.
- Cambiar el modelo `onChainState` de P26.
- Sustituir P13; este plan lo consume y lo concreta para lifecycle de chain.

## Definition Of Done Global

- No existe contenedor `bootnode` en el runtime objetivo.
- Una eleccion puede ejecutar el flujo completo: prepare, start, voting, close,
  tally, finalize, archive, stop y purge controlado.
- Besu usa storage persistente validado y con limites operativos.
- El Relayer no acepta votos despues del close y drena pendientes sin perdida.
- El tally puede leer la cadena despues del close.
- Una eleccion `CLOSED` no deja Besu corriendo indefinidamente.
- Todos los pasos criticos son idempotentes y auditados.
- Los runbooks usan `pti`, no scripts manuales como API operativa publica.

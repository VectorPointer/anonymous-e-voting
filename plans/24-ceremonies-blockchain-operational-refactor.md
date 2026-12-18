# P24-CEREMONIES-BLOCKCHAIN-OPERATIONAL-REFACTOR — Refactor operativo de ceremonias y blockchain

| Campo | Valor |
|---|---|
| Tipo | Arquitectura / DevOps / seguridad operativa / deuda P0 |
| Alcance | `Ceremonies`, `Blockchain/Blockchain-VPN`, `Blockchain/Relayer`, `Shared/cli`, `scripts/pti`, docs/runbooks |
| Estado | Proposed |
| Prioridad | P0 antes de release publica, demo internet honesta o uso con clientes |
| Refuerza | P01, P02, P09, P13, P23 |
| Continuacion | P18 (adaptador k8s, fuera de alcance de este plan) |

## Objetivo

Dejar `Ceremonies` y el despliegue blockchain en un estado correcto desde el
inicio para un producto SaaS operable: una unica API operativa (`pti`), naming
profesional, responsabilidades separadas, configuracion tipada y una arquitectura
que funcione en local y VM/bare-metal y sea extensible a k8s sin modificar el
dominio (P18 anade el driver; el dominio no cambia).

La eliminacion de scripts `.sh` legacy no es responsabilidad de este plan. P23
tiene la tabla autoritativa de que se elimina y cuando. Este plan define que
logica pasa a TS nativo; como consecuencia, P23 puede marcar esos scripts como
eliminables cuando las operaciones equivalentes esten verdes.

Este plan no es una migracion compatible. El repo esta pre-produccion: se permite
romper rutas, regenerar artefactos locales y cambiar contratos internos si el
resultado final es mas claro y seguro.

## Diagnostico

### `Ceremonies`

- La carpeta real es `Ceremonies/`, pero planes y READMEs heredados siguen
  usando `DevOps/Ceremonies/`.
- `Ceremonies/package.json` y `Ceremonies/Trustees/package.json` exponen Bash
  como API operativa (`dkg:start`, `tally`, `trustees:start`, `dkg:import`).
- `scripts/pti/ops/ceremonies/*.mjs` apuntan a `DevOps/Ceremonies/...`, ruta
  que no existe.
- `Trustees/` mezcla DKG, tally trustee, relay, crypto, persistencia local,
  publicacion al Backend y dev lifecycle en una sola carpeta.
- `TrusteeRouter` enruta actualmente tally, pero el scope real es mas amplio:
  cualquier protocolo multipartita (DKG relay, tally, y en el futuro los
  participantes de la ceremonia MPC del circuito ZK de P09). El nombre es
  correcto; la descripcion actual es incompleta.
- Hay configuracion fragmentada entre Bash, `.env`, `process.env`, Docker
  Compose y README.
- `Ceremonies/common/config.sh` reutiliza configuracion de
  `Blockchain/Blockchain-VPN/common/config.sh`, acoplando dominios que deben
  ser independientes.
- `Ceremonies/docker-compose.yml` contiene defaults operativos de ceremonia
  (`CEREMONY_ID`, `PROTOCOL_ELECTION_ID`, trustees, threshold), lo que
  contradice P02.
- `ROUTER_WS_PORT` no tiene un unico valor canonico: hay `8080` y `8090` segun
  fichero.
- `Trustees/.gitignore` no ignora `.env`, aunque existen `.env` reales en
  subcarpetas.
- `CHECKPOINT_PASSPHRASE` es opcional; P09 exige cifrado en reposo del estado
  de trustee.

### Blockchain

- El codigo real esta en `Blockchain/Blockchain-VPN/`, pero referencias
  heredadas (P23, scripts viejos) apuntan a `DevOps/Blockchain-VPN/...`.
- `pti ops blockchain` existe, pero todavia es `@sh-fallback` y puede estar
  roto por paths obsoletos.
- La red Besu se levanta con Bash y `docker run --network host`, no con un
  driver operativo tipado.
- `deploy-vote-stack.sh` mezcla levantar Besu, descargar bundle, desplegar
  contratos, importar al Backend, escribir `.env` del Relayer, editar registry
  y mandar SIGHUP/recrear contenedor — multiples responsabilidades en un solo
  script.
- Coexisten tres modelos de configuracion: `scripts/pti/lib/schema.mjs`,
  `Shared/cli/src/runtime/load-config.ts` y
  `Blockchain-VPN/common/config.sh`.
- El registro del Relayer sigue siendo JSON + fichero mutable + SIGHUP, no
  operacion auditada como exige P13.
- `k8s_not_supported()` bloquea k8s en la implementacion actual; el dominio
  debe ser neutral al runtime para que P18 pueda inyectar un driver sin
  modificar logica de negocio.

## Decisiones Arquitectonicas

1. **`pti` es la unica API operativa publica.** Ningun operador ejecuta scripts
   ni docker directamente para operar elecciones.

2. **Los scripts `.sh` legacy son responsabilidad de P23.** Este plan porta la
   logica a TS nativo. Cuando una operacion esta verde en TS, notifica a P23
   para que marque el `.sh` correspondiente como eliminable. P24 no elimina
   scripts directamente.

3. **`Ceremonies/` es runtime/libreria interna.** No es una interfaz que un
   operador ejecuta a mano. Toda entrada publica pasa por `pti ops ceremonies`.

4. **`Blockchain/Blockchain-VPN/` pasa a ser dominio TS en `Shared/cli`.** Los
   scripts actuales son la referencia de comportamiento, no la implementacion
   objetivo.

5. **`TrusteeRouter` mantiene su nombre.** Su scope es "routing de participantes
   en protocolos multipartita": actualmente DKG relay y tally; en el futuro
   potencialmente participantes de la ceremonia MPC del circuito (P09). Renombrar
   a `TallyRouter` reduciria el scope y obligaria a otro rename en el futuro.
   Se documenta el scope real en su README.

6. **El modelo Plan/apply es compatible con k8s sin ser k8s.** Cada operacion
   produce un `Plan` (estructura de datos pura, serializable a JSON) antes de
   ejecutarlo. Un `Plan` describe inputs, side effects, secretos requeridos,
   artefactos esperados y audit fields. Los drivers lo ejecutan: hoy
   `DockerDriver` y `ProcessDriver`; en P18 se anade `KubeDriver` implementando
   la misma interfaz. El dominio no cambia.

7. **Docker Compose es adaptador de desarrollo, no fuente de verdad operativa.**
   La config operativa viene del fichero de config tipado por modo. Compose se
   genera o se documenta como "no ejecutar en produccion".

8. **Besu no entra en k8s en produccion inicial.** Vive en hosts dedicados con
   WireGuard. Los Jobs `pti` operan contra esos hosts o generan artefactos que
   el operador aplica. P18 describe la frontera exacta.

9. **Naming sin ambiguedad.** UUID de portal: `portalElectionId`. Identificador
   criptografico: `protocolElectionId`. Red operacional: `chainRef`. EVM chain:
   `chainId`. No hay aliases legacy en APIs nuevas.

10. **No hay defaults silenciosos** para secretos, election ids, RPC URLs, router
    URLs, chain ids ni trustee ids. Config invalida falla rapido con mensaje
    concreto.

## Estado Final Esperado

```text
PTI-Project/
  Ceremonies/
    README.md                         # Operacion via pti; scope de TrusteeRouter documentado.
    TrusteeRouter/                    # Routing de participantes multipartita (DKG, tally, futuro MPC).
    Trustees/
      dkg/                            # DKG por eleccion, relay/client protocol.
      decrypt/                        # Descifrado parcial + pruebas.
      storage/                        # Persistencia cifrada obligatoria por modo.
      shared/                         # Tipos y contratos internos compartidos.
      cli/                            # Entradas internas llamadas por pti, no API publica.

  Shared/cli/src/
    domain/
      ceremonies/
        config.ts                     # Schema tipado de config de ceremonias.
        start-dkg.plan.ts
        open-tally.plan.ts
        join-dkg.plan.ts
        join-tally.plan.ts
        import-dkg-artifact.plan.ts
      blockchain/
        config.ts                     # Schema tipado de config de blockchain.
        prepare-election.plan.ts
        start-election.plan.ts
        stop-election.plan.ts
        archive-election.plan.ts
        check-election.plan.ts
        register-relayer-chain.plan.ts
        init-network.plan.ts
        bootstrap-node.plan.ts
        genesis/
        besu/
        relayer/
    drivers/                          # Interfaz comun; implementaciones intercambiables.
      docker/                         # DockerDriver — hoy el driver principal.
      process/                        # ProcessDriver — para operaciones en el host.
      fs/
      net/
      secrets/
      # kube/ — anadido por P18 sin modificar el dominio.

  scripts/pti/ops/
    ceremonies/*.mjs                  # Thin wrappers sobre Shared/cli domain; sin logica propia.
    blockchain/*.mjs                  # Thin wrappers sobre Shared/cli domain; sin logica propia.
```

API publica objetivo:

```bash
pti ops ceremonies start-dkg             --config <env> --confirm-election-id <portalElectionId>
pti ops ceremonies open-tally            --config <env> --confirm-election-id <portalElectionId>
pti ops ceremonies join-dkg              --config <env>
pti ops ceremonies join-tally            --config <env>
pti ops ceremonies import-dkg-artifact   --config <env> --file <path>

pti ops blockchain init-network          --config <env>
pti ops blockchain bootstrap-node        --config <env>
pti ops blockchain prepare-election      --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain start-election        --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain stop-election         --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain archive-election      --config <env> --confirm-election-id <portalElectionId>
pti ops blockchain check-election        --config <env>
pti ops blockchain register-relayer-chain --config <env>
```

Todos los comandos aceptan `--dry-run` que imprime el `Plan` sin ejecutarlo.
Todos los comandos escriben audit log al terminar.

## Fases

### Fase 0 — Congelar contratos y rutas canonicas

Responsables: arquitectura CLI/config, docs.

Acciones:

- Actualizar docs y READMEs para usar rutas reales: `Ceremonies/` y
  `Blockchain/Blockchain-VPN/`, no `DevOps/...`.
- Documentar en `Ceremonies/TrusteeRouter/README.md` el scope real del router:
  participantes multipartita (DKG relay, tally, extensible a P09 MPC).
- Definir en `Shared/cli` el tipo `Plan<T>`:
  - `inputs`: parametros validados y tipados.
  - `sideEffects`: lista declarativa de efectos (red, disco, API calls).
  - `requiredSecrets`: claves que deben estar en el store de secretos.
  - `expectedArtifacts`: paths de salida esperados.
  - `auditFields`: actor, modo, timestamps, hash del plan.
- Definir schemas TS para `CeremoniesConfig` y `BlockchainConfig` en
  `Shared/cli/src/domain/`.
- Anadir check de repo que falle si aparecen nuevas referencias a rutas
  `DevOps/Ceremonies` o `DevOps/Blockchain-VPN`.

DoD:

- `Plan<T>` es un tipo serializable a JSON sin perdida: `JSON.parse(JSON.stringify(plan))` produce un plan equivalente.
- Schemas rechazan placeholders en `production-isego` y `external-operator`.
- Documentacion e indice no contienen rutas operativas inexistentes.
- `pti ops ... --dry-run` puede construir un `Plan` sin ejecutar nada para al menos una operacion de ceremonias y una de blockchain.

### Fase 1 — Reparar la fachada `pti` y rutas rotas

Responsables: ops CLI, ceremonies, blockchain.

Acciones:

- Corregir wrappers en `scripts/pti/ops/ceremonies/*.mjs` para que referencien
  `Ceremonies/` correctamente, no `DevOps/Ceremonies/`.
- Corregir wrappers en `scripts/pti/ops/blockchain/*.mjs` para que referencien
  `Blockchain/Blockchain-VPN/` correctamente, no `DevOps/Blockchain-VPN/`.
- Cada wrapper que siga en `@sh-fallback` debe:
  - Pasar `--config` y todos los argumentos obligatorios de forma explicita.
  - Imprimir el `Plan` (aunque sea parcial) antes de invocar el script.
  - Escribir un audit log con el script legacy invocado.
  - Incluir un comentario con la referencia al step de P24 que lo reemplazara.

DoD:

- Ningun comando `pti ops ceremonies|blockchain` falla por path inexistente.
- Todo `@sh-fallback` imprime `Plan`, escribe audit log y documenta que script
  legacy ejecuta y en que fase de P24 desaparece.
- `npm run pti -- ops ... --help` documenta `--config` y `--dry-run`.

### Fase 2 — Ceremonies nativo en `Shared/cli`

Responsables: ceremonies domain, trustees crypto/runtime, router runtime.

Acciones:

- Portar `start-dkg`, `open-tally`, `join-dkg`, `join-tally` e
  `import-dkg-artifact` a TS nativo usando el tipo `Plan`.
- Mover validacion de URLs seguras, thresholds, trustees, source IPs, backend
  calls y router admin calls a `Shared/cli/src/domain/ceremonies/`.
- Eliminar dependencia de `Ceremonies/common/config.sh` y de
  `Blockchain/Blockchain-VPN/common/config.sh` en el codigo nuevo.
- Reorganizar `Trustees/src` por responsabilidad:
  `dkg/`, `decrypt/`, `storage/`, `shared/`, `cli/`.
- Hacer obligatorio el cifrado de secretos y checkpoints en `production-isego`
  y `external-operator`.
- Canonizar `ROUTER_WS_PORT` por modo en el schema. Un unico valor por modo;
  ningun README, fichero TS ni Compose usa un valor diferente.
- Convertir `Ceremonies/docker-compose.yml` en fixture de desarrollo generado
  desde la config tipada, no fuente de verdad operativa.
- Notificar a P23 (comentario en tabla autoritativa) que los scripts de
  `Ceremonies/isego/`, `Ceremonies/external/`, `Ceremonies/common/`,
  `Ceremonies/run-dkg.sh`, `Ceremonies/run-tally.sh`,
  `Trustees/dkg-bg.sh` y `Trustees/import-dkg-artifact.sh` ya no tienen
  consumidores en el dominio nuevo y pueden eliminarse en el ciclo de P23.

DoD:

- `pti ops ceremonies start-dkg --dry-run` y `open-tally --dry-run` producen
  un `Plan` completo sin invocar ningun `@sh-fallback`.
- Los joiners externos funcionan con `PTI_MODE=external-operator` y config
  firmable para client-kit (P17).
- No hay `electionId` ambiguo en APIs nuevas de ceremonias.
- `CHECKPOINT_PASSPHRASE` es obligatorio en modos no dev; la config la exige.
- Tests cubren: DKG local, tally local, reconexion de trustee, storage cifrado
  y rechazo de config insegura en modo produccion.

### Fase 3 — Blockchain nativo en `Shared/cli`

Responsables: blockchain domain, relayer integration.

Orden obligatorio dentro de la fase:

1. `register-relayer-chain`
2. `prepare-election`
3. `start-election`
4. `check-election`
5. `stop-election`
6. `archive-election`
7. `init-network` y `bootstrap-node`

Acciones:

- Portar generacion de genesis, static nodes, config Besu, bundle de eleccion
  y firmas a `Shared/cli/src/domain/blockchain/` usando el tipo `Plan`.
- Sustituir `docker run` directo por `DockerDriver` inyectado. El driver
  implementa una interfaz; `ProcessDriver` es el otro implementador existente.
  La interfaz esta disenada para que `KubeDriver` (P18) la implemente sin
  modificar el dominio.
- Mantener `--network host` solo como decision explicita del `DockerDriver` en
  modo VM/bare-metal, nunca embebida en logica de dominio.
- Separar despliegue de contrato de arranque de red Besu en planes distintos.
  Un plan puede depender del output de otro, pero no mezclan side effects.
- Registrar contratos en Backend por cliente HTTP interno tipado.
- Registrar `chainRef` en Relayer por API/store auditado (P13), no editando
  `.env` directamente ni confiando en SIGHUP como mecanismo principal.
- Notificar a P23 que `Blockchain/Blockchain-VPN/isego/deploy-vote-stack.sh`,
  `besu-network.sh` y los scripts bajo
  `Blockchain/Blockchain-VPN/{isego,external,common}/` ya no tienen
  consumidores en el dominio nuevo y pueden eliminarse en el ciclo de P23.

DoD:

- `pti ops blockchain prepare-election|start-election|check-election --dry-run`
  produce un `Plan` completo sin invocar ningun `@sh-fallback`.
- Una demo local levanta Besu y despliega contratos desde `pti` con config
  explicita y sin scripts manuales.
- Produccion ISEGO exige confirmacion tipada y audit log antes de cualquier
  side effect.
- No se escriben secretos en `.env` desde operaciones blockchain.
- `Relayer` recarga cadenas por mecanismo auditado y testeado (P13).
- Tests cubren: prepare/start/check local, produccion dry-run y external
  dry-run.

### Fase 4 — Limpieza final y publicabilidad

Responsables: docs/runbooks/tooling, QA.

Acciones:

- Actualizar READMEs de `Ceremonies/`, `Blockchain/`, `Relayer/`,
  `scripts/pti/` y runbooks. Ningun runbook menciona comandos Bash operativos.
- Anadir checks de tooling que bloqueen regresiones:
  - Nuevas referencias operativas a rutas `DevOps/...` inexistentes.
  - `electionId` ambiguo en contratos nuevos (sin prefijo `portal` o
    `protocol`).
  - Defaults operativos para IDs, RPC URLs o secretos en schemas.
- Regenerar fixtures locales y artefactos de demo desde la config tipada.
- Confirmar que P23 ha recibido notificacion de todos los scripts marcados en
  Fases 2 y 3.

DoD:

- Un operador nuevo ejecuta la demo completa usando solo `pti`, sin consultar
  ningun script legacy.
- `npm run pti -- doctor`, `config-validate`, checks TS y tests E2E pasan.
- La primera release publica no contiene scripts legacy operativos ni paths
  internos ISEGO en la API publica.

## Reglas De Trabajo

- Antes de portar una operacion, escribir el `Plan<T>` correspondiente con
  inputs, side effects, secretos y artefactos. El codigo viene despues.
- No se aceptan PRs que muevan Bash a otro sitio. O la logica pasa a TS con
  `Plan` o queda como `@sh-fallback` documentado segun P23.
- No se aceptan defaults silenciosos para secretos, election ids, RPC URLs,
  router URLs, chain ids o trustee ids.
- No se aceptan aliases legacy por compatibilidad.
- Si dos modulos necesitan el mismo helper, el helper vive en `Shared/cli`
  solo cuando hay dos consumidores reales — no antes.
- Si se encuentran artefactos locales incompatibles, se borran o regeneran en
  tests; no se introducen migraciones de datos.

## Matriz De Validacion

| Area | Validacion minima |
|---|---|
| Naming | Check estatico P01 + tests de parsers Shared |
| Config | `config-validate` por modo + rechazo de placeholders |
| Plan | `JSON.parse(JSON.stringify(plan))` produce plan equivalente |
| Ceremonies | DKG local, DKG external-operator dry-run, tally local, reconexion trustee |
| Storage trustee | Cifrado obligatorio en modos no dev |
| Blockchain | prepare/start/check local, produccion dry-run, external dry-run |
| Relayer | registro `chainRef`, hot reload auditado, no perdida outbox |
| Driver | `DockerDriver` testeado sin semantica de dominio; interfaz lista para P18 |
| Seguridad | Secretos redacted en logs/audit, `.env` no escritos desde ops, no hosts internos expuestos |
| Docs | Runbooks solo usan `pti`, sin rutas `DevOps/...` inexistentes |

## Riesgos

- **Alcance demasiado grande**: mitigacion con fases estrictamente ordenadas y
  contratos escritos antes que codigo. Fase 0 desbloquea todo lo demas.
- **Paralelizacion rompe integracion**: mitigacion con el tipo `Plan<T>` y
  schemas compartidos antes de portar runtime.
- **CLI se vuelve framework pesado**: prohibido introducir frameworks de
  terceros. Los drivers existen porque hay variantes reales hoy; no se anade
  un driver sin un segundo consumidor real.
- **Falsa seguridad por dry-run**: el `Plan` debe listar side effects completos
  y secretos requeridos, no solo el comando a ejecutar.
- **Presion para meter Besu en k8s**: no se hace en este plan. P18 exige
  estudio aparte; por defecto Besu queda en hosts dedicados.

## Fuera De Alcance

- Adaptar operaciones para ejecutarse como Jobs k8s: P18.
- Redisenar el protocolo criptografico de voto: P09, P10, P11.
- Meter Besu dentro de Kubernetes.
- Crear compatibilidad con scripts antiguos o artefactos legacy.
- Cambiar el modelo comercial de producto: P19, P20.
- Publicar release: este plan deja el repo listo para que P15, P17 y P23 Fase
  5 puedan ejecutarse.

# Catálogo de parámetros: Blockchain-VPN

Catálogo de parámetros operativos. Las claves se cargan a través de `common/config.sh` (P22.1) desde el archivo pasado con `--config` (ej. `config/examples/ops.isego.env.example`).

## Sección 1: Parámetros WireGuard del host

| Parámetro | Ubicación | Valor por defecto | Qué hace | Por qué existe | Cuándo cambiar | Riesgo si falta |
|---|---|---|---|---|---|---|
| Interfaz | `wg0.conf` [Interface] | `wg0` | Nombre de la interfaz WireGuard | Convención estándar | Si ya existe wg0 en uso | Sin interfaz no hay VPN |
| PrivateKey | `${BASE_DATA_DIR}/<rol>/wireguard/privatekey` | Generada por `wg genkey` | Clave privada WG del host | Identidad criptográfica del peer | Nunca (regenerar implica reconfigurar todos los peers) | Sin ella WG no arranca |
| PublicKey | `${BASE_DATA_DIR}/<rol>/wireguard/publickey` | Derivada de privatekey | Clave pública para peers | Los peers la usan en su [Peer] | Cambia si cambia la privada | Peers no pueden conectar |
| Address | `wg0.conf` [Interface] | ISEGO: `10.10.0.1/24`, Empresa: `10.10.0.2/24`, Auditora: `10.10.0.3/24` | IP VPN del host + CIDR | Dirección interna de la malla | Si el esquema de IPs cambia | Sin IP no hay comunicación VPN |
| `WG_CIDR_PREFIX` | `config/examples/ops.isego.env.example` | Derivado de `WG_SUBNET` (`24`) | Máscara CIDR usada al generar `Address` en `wg0.conf` | Permite cambiar la subred sin tocar el script | Si la red deja de ser `/24` | Config WG inconsistente con la red esperada |
| ListenPort | `wg0.conf` [Interface] | `51820` | Puerto UDP de escucha WG | Único puerto público aceptable | Si hay conflicto con otro servicio | Peers remotos no conectan |
| Endpoint (de cada peer) | `wg0.conf` [Peer] | `<hostname_público>:51820` | IP/DNS público + puerto del peer remoto | WG necesita saber dónde enviar paquetes | Si la IP pública o DNS del peer cambia | El túnel no se establece |
| AllowedIPs (de cada peer) | `wg0.conf` [Peer] | `<IP_WG_del_peer>/32` | Rango de IPs permitido desde ese peer | Routing de tráfico por el túnel | Si se amplía la subred | Tráfico descartado o ruteo incorrecto |
| PersistentKeepalive | `wg0.conf` [Peer] | `25` (segundos) | Envía keepalive para NAT traversal | Mantiene el túnel activo detrás de NAT | Si no hay NAT, se puede quitar | Conexiones caen tras timeout de NAT |
| MTU | No tocado en MVP | Default del sistema | Tamaño máximo de paquete | — | Si hay problemas de fragmentación | No usado en este MVP |
| PostUp/PostDown | No usados en MVP | — | Hooks al activar/desactivar WG | — | Si se necesitan reglas iptables | No usado en este MVP |
| Persistencia al boot | Manual: `systemctl enable wg-quick@wg0` | No activado por defecto | WG arranca con el sistema | Disponibilidad tras reinicio | Si se necesita permanencia | WG no arranca tras reboot |

## Sección 2: Parámetros Besu del nodo

| Parámetro | Ubicación | Valor | Qué hace | Por qué existe | Cuándo cambiar | Riesgo si falta |
|---|---|---|---|---|---|---|
| Imagen Docker | `config/examples/ops.isego.env.example` | `hyperledger/besu:26.2.0` | Imagen Besu oficial | Versión fija para reproducibilidad | Al actualizar Besu | Versión incorrecta puede romper consenso |
| `data-path` | `config.toml` | `/opt/besu/data` | Directorio de datos dentro del contenedor | Montaje bind a dir del host | No debería cambiar | Besu no encuentra datos |
| `genesis-file` | `config.toml` | `/opt/besu/data/genesis.json` | Fichero genesis de la red | Define la red Besu | Nunca (se genera por elección) | Besu no arranca |
| `node-private-key-file` | `config.toml` | `/opt/besu/data/key` | Clave privada secp256k1 del nodo | Identidad del nodo en la red | Nunca | Sin identidad, no puede participar |
| `static-nodes-file` | `config.toml` | `/opt/besu/data/static-nodes.json` | Lista de enode peers estáticos | Fuente de verdad del peering | Si cambia la topología | Sin peers, nodo aislado |
| `bootnodes` | No usado | — | Mecanismo de discovery dinámico de Besu | **No se usa.** La arquitectura premium usa `static-nodes.json` como fuente de verdad y no crea un contenedor `bootnode` dedicado. Besu no tiene NAT hole punching fiable, por eso se usa WireGuard y no el discovery dinámico. | — | No usado en esta arquitectura |
| `p2p-host` | `config.toml` (generado) | IP WG del host (ej: `10.10.0.1`) | IP donde Besu escucha P2P | **Siempre debe ser la IP WireGuard del host, nunca una IP pública ni `0.0.0.0`.** El `prepare-election.sh` la inyecta desde el `node-registration.json`. | Si cambia la IP WG del host | Peering por IP pública o `0.0.0.0` = Besu expuesto fuera de la VPN |
| `p2p-port` | `config.toml` (generado) | rpc: `30302`, v1: `30303`, v2: `30304`, empresa: `30303`, auditora: `30303` | Puerto TCP P2P | ISEGO necesita puertos distintos por nodo; los externos pueden compartirlo si viven en hosts distintos | Si hay conflicto o se colocalizan nodos | Nodos no pueden comunicar |
| `max-peers` | No fijado | Default Besu (25) | Máximo de peers | Default es suficiente para 6 nodos | Si la topología crece | No usado explícitamente |
| `discovery-enabled` | `config.toml` | `false` | Desactiva discovery UDP | Peering por static-nodes, no por descubrimiento | Nunca en este MVP | Discovery público = riesgo de seguridad |
| `nat-method` | `config.toml` | `NONE` | Desactiva detección NAT | Con --network host y WG, no hay NAT para Besu | Si se cambia el modelo de red | Besu anuncia IP incorrecta |
| `host-allowlist` | `config-rpc.toml` | `["*"]` | Hosts permitidos para RPC | Permite conexiones al RPC | Si se quiere restringir | RPC rechaza peticiones |
| `rpc-http-enabled` | `config.toml` | `true` (solo nodo rpc), `false` (resto) | Activa endpoint HTTP JSON-RPC | Solo ISEGO RPC lo necesita | No cambiar en externos | Externos expondrían RPC |
| `rpc-http-host` | `config-rpc.toml` (generado) | IP WG de ISEGO (`10.10.0.1`) | IP donde escucha RPC HTTP | **Solo accesible por VPN** | Si cambia la IP WG | RPC expuesto a Internet si se pone 0.0.0.0 |
| `rpc-http-port` | `config-rpc.toml` | `8545` | Puerto HTTP RPC | Puerto estándar Ethereum | Si hay conflicto | Herramientas no conectan |
| `rpc-http-api` | `config-rpc.toml` | `["ETH","NET","WEB3","QBFT","ADMIN"]` | APIs expuestas por RPC | Funcionalidad mínima + gestión QBFT | Si se necesitan más APIs | Funcionalidad limitada |
| `rpc-http-cors-origins` | `config-rpc.toml` | `["*"]` | CORS para RPC | Permite llamadas desde navegadores | Si se quiere restringir | Frontend no conecta |
| `rpc-ws-enabled` | `config.toml` | `false` | WebSocket RPC | No necesario en MVP | Si se necesitan suscripciones | No usado en este MVP |
| `metrics-enabled` | `config-rpc.toml`, `config-validator.toml` | `false` | Métricas Prometheus | No necesario en MVP | Si se monta monitorización | No usado en este MVP |
| `min-gas-price` | `config.toml` | `1000` | Gas price minimo aceptado (wei) | Evita txs con gas 0 que causan problemas con algunas herramientas | Si se cambia la politica de gas | Transacciones rechazadas si gasPrice < valor |
| `logging` | `config.toml` (generado) | `INFO` | Nivel de logs | Operacion normal | `DEBUG` para troubleshooting | Demasiado o poco detalle en logs |
| `revert-reason-enabled` | `config-rpc.toml` | `true` | Incluye razon del revert en errores RPC | Depuracion de smart contracts | Nunca en este MVP | Errores de contrato sin explicacion |
| `sync-mode` | `config-rpc.toml`, `config-validator.toml` | `FULL` | Modo de sincronizacion | Red QBFT privada requiere sync completo | Nunca en este MVP | Nodo no sincroniza correctamente |

## Sección 3: Parámetros de genesis y QBFT

| Parámetro | Ubicación | Valor | Qué hace | Por qué existe | Cuándo cambiar | Riesgo si falta |
|---|---|---|---|---|---|---|
| `chainId` | `genesis.json` > `config` | Proporcionado por `--chain-id` (ej: `1337`) | Identificador único de la cadena | Cada elección tiene su propia cadena | Cada nueva elección | Colisión con otra red |
| Validadores iniciales | `genesis.json` > `extraData` | 4 direcciones derivadas de claves de validadores | Validadores QBFT del bloque 0 | Define quién puede producir bloques | Si cambia el conjunto de validadores | Red no arranca sin validadores válidos |
| `blockperiodseconds` | `genesis.json` > `config.qbft` | `2` | Segundos entre bloques | Cadencia de producción de bloques | Si se necesita mayor throughput | Bloques demasiado lentos o rápidos |
| `emptyblockperiodseconds` | `genesis.json` > `config.qbft` | Vacío (desactivado) | Permite omitir bloques vacíos en redes ociosas | Ya disponible en Besu 26.2.0, pero el MVP conserva el comportamiento actual por defecto | Si se quiere reducir ruido cuando no hay transacciones | La cadencia de bloques cambia respecto a lo esperado |
| `epochlength` | `genesis.json` > `config.qbft` | `30000` | Bloques por época QBFT | Reinicio periódico de votos de validadores | Raramente | Default razonable |
| `requesttimeoutseconds` | `genesis.json` > `config.qbft` | `10` | Timeout para propuestas QBFT | Tolerancia a latencia de red | Si la VPN tiene alta latencia | Consenso inestable |
| `gasLimit` | `genesis.json` | `0x1fffffffffffff` | Gas máximo por bloque | Límite amplio para red privada | Si se necesita limitar | Bloques potencialmente grandes |
| `zeroBaseFee` | `genesis.json` > `config` | `true` | Base fee EIP-1559 a cero | Red privada sin coste real | Nunca en este MVP | Transacciones requieren ETH |
| `berlinBlock` | `genesis.json` > `config` | `0` | Activación hard fork Berlin | Funcionalidad EVM moderna | No cambiar | Incompatibilidad EVM |
| `londonBlock` | `genesis.json` > `config` | `0` | Activacion hard fork London | EIP-1559 activo desde bloque 0 | No cambiar | Incompatibilidad EVM |
| `shanghaiTime` | `genesis.json` > `config` | `0` | Activacion hard fork Shanghai | Habilita PUSH0 (Solidity 0.8.20+) | No cambiar | Contratos compilados con Solidity >= 0.8.20 fallan |
| `difficulty` | `genesis.json` | `0x1` | Dificultad inicial | Requerido por formato genesis | No aplica en QBFT (consenso BFT) | Error de formato |
| `mixHash` | `genesis.json` | `0x6374...6365` | Hash mágico QBFT | Identificador de consenso QBFT | No cambiar | Besu no reconoce el genesis como QBFT |
| Hash de `genesis.json` | `election-manifest.json` > `genesisHash` | SHA256 del fichero | Integridad del genesis | Verificación de que no fue alterado | Se recalcula cada vez | Bundle comprometido pasa desapercibido |

## Sección 4: Parámetros de scripts, entorno y runtime

| Parámetro | Ubicación | Valor | Qué hace |
|---|---|---|---|
| `electionId` | Argumento `--election-id` | Ej: `eleccion-001` | Identificador único de la elección. Determina nombres de contenedores, directorios y artefactos |
| `role` | Argumento `--role` o derivado | `empresa`, `auditora`, `validator-isego-1`, etc. | Rol del nodo en la elección |
| `BESU_BASE_DATA_DIR` | `config/examples/ops.isego.env.example` | `/srv/pti/besu` (producción) | Raiz de todos los datos persistentes Besu. Se reexporta como `BASE_DATA_DIR` para los scripts. |
| `LOCALHOST_MODE` | Variable de entorno | Vacía | Permite simular el flujo en un solo host sin `wg`; genera claves WireGuard de placeholder y solo debe usarse para pruebas locales |
| `WG_SUBNET` | `config/examples/ops.isego.env.example` | `10.10.0.0/24` | Subred WireGuard esperada por el MVP |
| `WG_CIDR_PREFIX` | `config/examples/ops.isego.env.example` | `24` | Prefijo CIDR usado al generar `Address` en `wg0.conf` |
| `BESU_DOCKER_USER` | `config/examples/ops.isego.env.example` | `$(id -u):$(id -g)` | Usuario del contenedor Besu; por defecto hereda el UID:GID del proceso que lanza el script para evitar fallos de permisos en local y con `sudo` |
| `QBFT_EMPTY_BLOCK_PERIOD_SECONDS` | `config/examples/ops.isego.env.example` | Vacío | Activa `emptyblockperiodseconds` en el genesis si se define |
| Nombre contenedor | Convención | `besu-{electionId}-{role}` | Identificación única de contenedor Docker |
| Directorio de elección | Convención | `{BASE_DATA_DIR}/chains/{chainRef}/` | Todos los datos Besu de una elección |
| Directorio de nodo | Convención | `{electionDir}/{role}/` | Datos específicos de un nodo en una elección |
| Logs | `docker logs <container>` | Stdout/stderr del contenedor | Logs de Besu accesibles vía Docker |
| `VALIDATOR_EXTERNAL_P2P_PORT` | `config/examples/ops.isego.env.example` | `30303` | Puerto base para validadores externos cuando cada uno vive en un host distinto |
| `VALIDATOR_EMPRESA_P2P_PORT` | `config/examples/ops.isego.env.example` | Hereda `VALIDATOR_EXTERNAL_P2P_PORT` | Permite sobrescribir el puerto P2P de Empresa, útil en localhost o colocalización |
| `VALIDATOR_AUDITORA_P2P_PORT` | `config/examples/ops.isego.env.example` | Hereda `VALIDATOR_EXTERNAL_P2P_PORT` | Permite sobrescribir el puerto P2P de Auditora, útil en localhost o colocalización |
| `bundleVersion` | `election-manifest.json` | `1.0.0` | Versión del formato del bundle |
| `runtimeVersion` | `node-registration.json` | `Ubuntu/Debian + Docker Engine + WireGuard + bash` | Runtime soportado esperado |
| `audit-package` | `{electionDir}/audit-package-{electionId}.tar.gz` | Generado por `archive-election.sh` | Paquete final con manifests, logs, hashes e identidades |
| `DOCKER_LOG_MAX_SIZE` | `config/examples/ops.isego.env.example` | `50m` | Tamano maximo de cada fichero de log de contenedor Docker |
| `DOCKER_LOG_MAX_FILE` | `config/examples/ops.isego.env.example` | `5` | Numero maximo de ficheros de log rotados por contenedor |

## Sección 5: Campos de artefactos

### `node-registration.json`

| Campo | Tipo | Descripción |
|---|---|---|
| `role` | string | `isego`, `empresa` o `auditora` |
| `wireguardPublicKey` | string | Clave pública WireGuard del host |
| `wireguardEndpoint` | string | `host:puerto` público para WireGuard |
| `wireguardVpnIp` | string | IP asignada en la VPN (ej: `10.10.0.2`) |
| `besuValidatorPublicKey` | string | Clave pública Besu del validador (solo en externos) |
| `besuValidatorAddress` | string | Dirección Ethereum derivada (solo en externos) |
| `besuNodes` | object | Claves públicas de todos los nodos Besu (solo en ISEGO) |
| `runtimeVersion` | string | Runtime soportado |
| `generatedAt` | string | Timestamp ISO 8601 |

### `election-manifest.json`

| Campo | Tipo | Descripción |
|---|---|---|
| `electionId` | string | Identificador de la elección |
| `chainId` | number | Chain ID de la red Besu |
| `bundleVersion` | string | Versión del bundle |
| `genesisHash` | string | SHA256 de `genesis.json` |
| `staticNodesHash` | string | SHA256 de `static-nodes.json` |
| `validators` | array | Lista de validadores con rol y dirección |
| `nodes` | object | Mapa de todos los nodos con host (IP WG) y puertos |
| `wireguardPeers` | array | IPs WireGuard de todos los peers |
| `artifacts` | array | Lista de ficheros incluidos en el bundle |
| `generatedAt` | string | Timestamp ISO 8601 |
| Firma | `election-manifest.sig` | RSA-SHA256 del manifest |

### `audit-package`

| Elemento | Descripción |
|---|---|
| `election-manifest.json` + `.sig` | Manifest firmado de la elección |
| `genesis.json` | Genesis de la red |
| `static-nodes.json` | Peers estáticos |
| `validator-identities.json` | Rol y dirección de cada validador |
| `logs/*.log` | Logs de cada contenedor Besu |
| `last-block-number.json` | Último bloque al momento del cierre |
| `checksums.sha256` | Hashes SHA256 de todos los ficheros |
| Tarball firmado | `audit-package-{electionId}.tar.gz` + `.sig` |

Cada organización genera su parte:
- **ISEGO**: paquete completo con logs de sus 4 nodos
- **Empresa/Auditora**: paquete local con logs de su validador y clave pública (NO privada)

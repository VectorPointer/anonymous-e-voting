# Relayer - Documento de Diseño

## 1. Resumen Ejecutivo

El Relayer es el modulo que permite que un ciudadano vote en blockchain sin tener una cuenta EVM, sin gestionar claves de blockchain y sin pagar gas. El votante envia al sistema un voto ya cifrado y una prueba de conocimiento cero. El Relayer comprueba que el paquete tiene forma valida, verifica la prueba fuera de la cadena cuando dispone del bundle criptografico, guarda la intencion de voto en una base de datos durable y, mas tarde, publica la transaccion en la red blockchain correspondiente.

La idea principal es separar dos acciones que no deben mezclarse:

| Accion | Donde ocurre | Motivo |
| --- | --- | --- |
| Aceptar un voto | HTTP + PostgreSQL | Debe ser rapido y no depender de que el nodo blockchain este disponible en ese instante |
| Publicar en blockchain | Workers internos | Puede ser lento, puede fallar temporalmente y necesita gestion de nonces, firma y recuperacion |

Con este diseno, el usuario recibe un recibo firmado en cuanto su voto queda guardado de forma durable. La confirmacion on-chain llega despues, de forma asincrona.

El Relayer no genera votos, no descifra votos, no decide el contenido del voto y no puede modificarlo sin que el contrato lo rechace. Si el Relayer actua mal, puede retrasar o censurar una publicacion, pero no puede convertir un voto valido en otro voto valido distinto, porque el contrato `VotingContract` verifica la prueba ZK y el nullifier on-chain.

## 2. Contexto En El Sistema

El sistema de votacion se puede entender como una cadena de responsabilidades:

```text
Ciudadano (navegador)
    |
    | voto cifrado + prueba ZK
    v
Relayer
    |
    | firma transaccion con clave interna y paga gas
    v
Blockchain EVM / Hyperledger Besu
    |
    | VotingContract.castVote(publicInputs, proof)
    v
Contrato on-chain
```

El navegador del ciudadano construye un voto privado. Ese voto incluye:

| Elemento | Que significa |
| --- | --- |
| Voto cifrado | El contenido del voto no se ve en claro |
| Prueba ZK | Demuestra que el voto cumple las reglas sin revelar la opcion elegida |
| Nullifier | Identificador criptografico unico que impide votar dos veces |
| Merkle root | Raiz del censo congelado contra el que se valida pertenencia |
| Election ID | Identificador canonico de la eleccion en el protocolo |

El Relayer recibe ese paquete y lo convierte en una llamada al contrato. El ciudadano nunca firma una transaccion EVM. La firma EVM la hace el Relayer con una clave operacional interna.

## 3. Glosario Y Variables Clave

Esta seccion existe para que el documento se pueda entender sin haber trabajado antes en el modulo.

| Termino | Significado |
| --- | --- |
| Relayer | Servicio backend que recibe votos, los persiste y los publica en blockchain |
| EVM | Maquina virtual compatible con Ethereum donde se ejecuta `VotingContract` |
| Besu | Cliente EVM usado para redes privadas premium |
| RPC | API HTTP del nodo blockchain para leer estado y enviar transacciones |
| Gas | Coste de ejecutar una transaccion EVM; en esta red privada lo paga el Relayer |
| Signer | Cuenta EVM interna del Relayer que firma transacciones |
| Nonce | Numero secuencial obligatorio por signer en EVM; evita repetir transacciones |
| Outbox | Tabla durable donde se guardan intenciones pendientes antes de publicarlas |
| Worker | Proceso interno que procesa trabajo en segundo plano |
| Chain | Red blockchain concreta |
| `chainId` | Identificador EVM usado en la firma para evitar replay entre redes |
| `chainRef` | Identificador operacional interno de una red concreta |
| Registry | Fichero JSON que relaciona redes, elecciones, RPCs y claves del Relayer |
| `protocolElectionId` | Identificador canonico de eleccion usado por el protocolo y el contrato |
| `portalElectionId` | UUID de la eleccion dentro del Backend/portal |
| `electionAddress` | Direccion del `VotingContract` desplegado para esa eleccion |
| `voteKeysBundle` | Bundle criptografico usado para verificar la prueba ZK off-chain |
| Nullifier | Valor unico por votante/eleccion que impide doble voto sin revelar identidad |
| HMAC | Firma simetrica usada para proteger los recibos del Relayer |
| `premium` | Tier con red dedicada por eleccion |
| `free` | Tier futuro con red compartida por varias elecciones |

### `chainRef` Vs `chainId`

`chainId` es necesario para seguridad EVM, pero no basta como identidad operacional. Dos redes distintas podrian compartir accidentalmente el mismo `chainId`, especialmente en desarrollo o despliegues privados.

Por eso el Relayer usa `chainRef` como identidad interna estable. Ejemplos:

| Caso | `chainRef` | `chainId` |
| --- | --- | --- |
| Red free compartida | `free-main` | `1337` |
| Red premium de una eleccion | `premium-<portalElectionId>` | `900001` |

El `chainId` protege la firma EVM. El `chainRef` protege la operacion del sistema: RPC, signer, health, backoff, nonces y trabajos pendientes.

### `portalElectionId`, `protocolElectionId` y `chainId`

Estos nombres se parecen, pero no representan lo mismo:

| Nombre | Que identifica | Formato tipico | Donde se usa |
| --- | --- | --- | --- |
| `portalElectionId` | La eleccion como objeto de negocio del Backend/portal | UUID | Rutas `/e/:id`, permisos, jobs, carpetas de artefactos |
| `protocolElectionId` | La eleccion dentro del protocolo criptografico | `0x` + 32 bytes | Payload de voto, registry, contrato, recibos y artefactos publicos |
| `chainId` | La red EVM, no la eleccion | Numero entero | Firma EVM, RPC `eth_chainId`, proteccion anti-replay |
| `chainRef` | La red como recurso operativo del Relayer | String interno | Registry, workers, health, nonces, backoff |

La regla practica es directa: UUID del portal es `portalElectionId`; valor `0x` + 32 bytes usado por circuito/contrato es `protocolElectionId`.

Ejemplo de una misma eleccion:

```text
portalElectionId = "313870b9-d17c-49f2-97ba-843578966a13"
protocolElectionId = "0x8b7f...32-bytes..."
chainRef = "premium-313870b9-d17c-49f2-97ba-843578966a13"
chainId = 900001
electionAddress = "0x1111111111111111111111111111111111111111"
```

El Relayer necesita los cinco porque contestan preguntas distintas:

| Pregunta | Campo |
| --- | --- |
| Que eleccion del portal genero estos artefactos | `portalElectionId` |
| Que eleccion verifica el circuito y el contrato | `protocolElectionId` |
| En que red operacional publico la transaccion | `chainRef` |
| Que numero de red se firma en la transaccion EVM | `chainId` |
| A que contrato concreto llamo | `electionAddress` |

## 4. Tecnologias Y Justificacion

El modulo usa tecnologias comunes y faciles de operar. No introduce colas externas, orquestadores ni frameworks pesados porque el problema principal se resuelve con PostgreSQL, workers internos y RPC EVM.

| Tecnologia | Para que se usa | Por que encaja |
| --- | --- | --- |
| TypeScript strict | Modelar payloads, errores y configuracion | Detecta errores antes de runtime en codigo que maneja pruebas y transacciones |
| Express 5 | API HTTP del Relayer | Es pequeno, explicito y no oculta el ciclo de vida de la peticion |
| ethers.js v6 | Firma offline, llamadas RPC y transacciones EVM | Es una libreria estandar para EVM y evita implementar firma o serializacion manual |
| PostgreSQL | Outbox, nonces, recibos y locks | Aporta ACID, indices, `FOR UPDATE SKIP LOCKED` y advisory locks en una unica dependencia |
| `pg` | Driver SQL directo | Permite controlar las queries y usar primitivas PostgreSQL sin pelearse con un ORM |
| `crypto-core` WASM | Verificacion ZK off-chain | Reutiliza el mismo nucleo criptografico que el cliente y evita reimplementar Groth16 en Node |
| `node:crypto` | HMAC de recibos | Es nativo, auditado y suficiente para firmar consultas de estado |
| JSON-RPC EVM | Interfaz con la red donde vive el contrato | El Relayer opera contra metodos `eth_*` y ABI Solidity, no contra APIs propias de Besu |
| Hyperledger Besu | Implementacion concreta de la red EVM privada premium | Permite contratos Solidity, consenso privado QBFT y operacion controlada |
| Registry JSON | Configuracion de redes y elecciones | Permite anadir cadenas o elecciones sin cambiar codigo |

Decisiones deliberadas:

- No se usa ORM porque el esquema es pequeno y el Relayer necesita SQL explicito para locks e indices.
- No se usa Redis, Kafka ni una cola externa en el MVP porque PostgreSQL ya proporciona durabilidad y coordinacion suficiente para el outbox.
- No se guarda ninguna clave privada en el registry; solo referencias como `env:RELAYER_KEY`.

## 5. Responsabilidad Del Relayer

El Relayer hace estas tareas:

| Responsabilidad | Descripcion |
| --- | --- |
| Recibir votos | Expone `POST /api/votes` para aceptar `VoteSubmissionPayload` canonicos |
| Validar estructura | Comprueba tipos, longitudes, hex y version de protocolo |
| Resolver eleccion | Busca `protocolElectionId -> chainRef + chainId + electionAddress + bundle` |
| Verificar ZK off-chain | Usa `crypto-core` WASM para rechazar pruebas invalidas antes de gastar gas |
| Persistir intencion | Inserta una fila en `vote_intents` antes de responder al usuario |
| Firmar transacciones | Usa una clave interna referenciada por `relayerKeyRef` |
| Gestionar nonces | Reserva nonces de forma segura por red y signer |
| Emitir a blockchain | Envia raw transactions al RPC de la red correspondiente |
| Confirmar | Lee receipts on-chain y actualiza estado |
| Recuperar | Reemite transacciones estancadas y rellena huecos de nonce |
| Firmar recibos | Devuelve un recibo HMAC para consultar estado sin sesion |

El Relayer no hace estas tareas:

| No responsabilidad | Motivo |
| --- | --- |
| No genera votos | El voto se genera en el cliente siguiendo el protocolo criptografico |
| No descifra votos | El descifrado pertenece al flujo de tally/trustees |
| No decide el resultado | Solo publica datos verificables en el contrato |
| No custodia identidad del votante | Trabaja con nullifiers y recibos, no con identidad civil |
| No opera un provider global | Cada red tiene su propio runtime |

## 6. Flujo De Voto Completo

### 6.1 Flujo desde el punto de vista del ciudadano

1. El ciudadano abre la eleccion en el navegador.
2. El navegador descarga los artefactos publicos necesarios.
3. El navegador construye un voto cifrado y una prueba ZK.
4. El navegador envia el paquete al Relayer.
5. El Relayer responde `202 Accepted` con un recibo firmado.
6. El ciudadano puede consultar el estado usando ese recibo.
7. Cuando la transaccion se confirma, el estado pasa a `confirmed`.

### 6.2 Flujo interno del Relayer

```text
POST /api/votes
    |
    | validar payload
    | detectar duplicado por protocolElectionId + nullifier
    | resolver eleccion en registry
    | verificar ZK off-chain si hay bundle
    | insertar vote_intents(status='queued')
    v
202 Accepted + recibo HMAC

Workers en segundo plano
    |
    | preflight con eth_call
    | reservar nonce
    | firmar raw transaction
    | broadcast al RPC
    | esperar receipt
    v
confirmed / reverted / pending
```

La respuesta HTTP no espera a que Besu confirme la transaccion. Esto es intencional: un RPC lento o una red temporalmente caida no deben bloquear la aceptacion durable del voto.

## 7. Patron Central: Transactional Outbox

El patron Transactional Outbox consiste en guardar primero una intencion en una base de datos transaccional y procesarla despues de forma asincrona.

En palabras simples: el Relayer no intenta hacer todo en la misma peticion HTTP. Primero apunta en una libreta fiable que hay un voto que publicar. Cuando ya esta apuntado, responde al usuario. Luego, un trabajador interno lee esa libreta y publica el voto en blockchain.

### 7.1 Por que hace falta

Enviar una transaccion a blockchain puede fallar por motivos que no significan que el voto sea invalido:

| Fallo posible | Que ocurre si no hay outbox |
| --- | --- |
| RPC lento | El usuario espera demasiado o la peticion expira |
| RPC caido | El voto no se puede publicar en ese instante |
| Proceso reiniciado | Se podria perder una transaccion a medio camino |
| Nonce bloqueado | Las siguientes transacciones quedan pendientes |
| Mempool descarta tx | Hay que reemitir la raw transaction |

Con outbox, aceptar el voto y publicarlo son fases separadas. La primera es rapida y durable. La segunda es recuperable.

### 7.2 Fases del outbox

| Fase | Estado interno | Que significa |
| --- | --- | --- |
| Aceptado | `queued` | El voto esta guardado y pendiente de publicar |
| Preparado | `broadcasting` | Ya se firmo una transaccion y existe raw tx |
| Emitido | `pending_confirmation` | El RPC acepto o conoce la transaccion |
| Confirmado | `confirmed` | La transaccion se mino correctamente |
| Rechazado | `reverted` | El contrato o la EVM rechazaron la transaccion |

El endpoint publico simplifica estos estados a tres:

| Estado publico | Estados internos incluidos |
| --- | --- |
| `pending` | `queued`, `broadcasting`, `pending_confirmation` |
| `confirmed` | `confirmed` |
| `reverted` | `reverted` |

### 7.3 Por que es riguroso

El outbox usa propiedades ACID de PostgreSQL. Cuando el Relayer responde al ciudadano, la fila ya esta persistida. Si el proceso cae justo despues, los workers pueden continuar al reiniciar.

Tambien permite usar `FOR UPDATE SKIP LOCKED`, que es una tecnica comun para que varios procesos lean trabajo pendiente sin pisarse. Aunque hoy el despliegue principal sea una instancia, el diseno no queda atado a un mutex en memoria.

## 8. Arquitectura Multi-Red

El runtime final del Relayer no usa variables globales tipo `BESU_RPC_URL`, `BESU_CHAIN_ID` o `RELAYER_PRIVATE_KEY` como modelo de produccion. En su lugar usa un registry v2.

Ejemplo simplificado:

```json
{
  "version": 2,
  "chains": [
    {
      "chainRef": "premium-local-001",
      "tier": "premium",
      "chainId": 1337,
      "rpcUrl": "http://127.10.0.1:8545",
      "relayerKeyRef": "env:LOCALHOST_RELAYER_PRIVATE_KEY"
    }
  ],
  "elections": [
    {
      "protocolElectionId": "0x...",
      "chainRef": "premium-local-001",
      "electionAddress": "0x1111111111111111111111111111111111111111",
      "voteKeysBundlePath": "../Backend/public-artifacts/elections/<id>/crypto-core/vote-keys.bundle",
      "portalElectionId": "<uuid-del-backend>"
    }
  ]
}
```

Este JSON no es una simple lista de URLs. Es el mapa que permite responder a la pregunta clave del Relayer: "si llega un voto para esta eleccion criptografica, en que red, con que signer y contra que contrato tengo que publicarlo?".

La separacion en `chains[]` y `elections[]` evita duplicar configuracion:

| Parte | Contiene | Cambia cuando |
| --- | --- | --- |
| `chains[]` | Datos de una red: `chainRef`, `tier`, `chainId`, `rpcUrl`, `relayerKeyRef` | Se crea, rota o retira una red |
| `elections[]` | Datos de una eleccion: `protocolElectionId`, `chainRef`, `electionAddress`, bundle ZK, `portalElectionId` | Se despliega o registra una eleccion |

Con una red premium, normalmente hay una entrada en `chains[]` y una entrada en `elections[]`. Con una red free futura, podria haber una sola entrada en `chains[]` y muchas elecciones apuntando al mismo `chainRef`.

Ejemplo conceptual:

```text
premium:
  chain premium-A -> election A
  chain premium-B -> election B

free:
  chain free-main -> election C
                  -> election D
                  -> election E
```

Para el codigo que acepta votos, ambos casos son iguales: resolver `protocolElectionId` devuelve siempre `chainRef`, `chainId`, `electionAddress` y bundle. La diferencia de producto vive en los datos del registry, no en un `if premium/free` repartido por el caso de uso.

### 8.1 Premium y Free

| Tier | Modelo | Consecuencia |
| --- | --- | --- |
| `premium` | Una red dedicada por eleccion | Aislamiento completo de RPC, signer, gas, nonces y auditoria |
| `free` | Varias elecciones en una red compartida | Menor coste, menor aislamiento |

El codigo del Relayer trata ambos tiers igual. La diferencia esta en la configuracion del registry. Esta decision evita duplicar logica y cumple Open/Closed: anadir redes o elecciones nuevas no requiere cambiar el caso de uso de voto.

## 9. Componentes Internos

Los componentes internos se pueden leer como tres capas: entrada HTTP, nucleo de aplicacion y adaptadores de infraestructura.

### 9.1 Entrada HTTP

| Componente | Responsabilidad | No hace |
| --- | --- |
| `routes.ts` | Monta los endpoints Express | No contiene logica de negocio |
| `vote.controller.ts` | Traduce `POST /api/votes` a `CastVote.execute(...)` | No firma transacciones |
| `vote-status.controller.ts` | Valida el recibo y consulta estado | No expone nullifiers por URL |
| `ready.controller.ts` | Comprueba readiness global, por red y por eleccion | No modifica estado |
| `stats.controller.ts` | Lee contadores on-chain | No calcula resultados electorales |

### 9.2 Nucleo de aplicacion

| Componente | Responsabilidad | Idea principal |
| --- | --- | --- |
| `CastVote` | Caso de uso principal para aceptar votos | Valida, resuelve, prepara, persiste y devuelve recibo |
| `GetVoteStatus` | Caso de uso para consultar estado | Solo responde si el recibo HMAC es valido |
| `VoteValidator` | Validacion estructural del payload | Rechaza basura antes de tocar crypto o DB |
| `VotePreparation` | Verificacion ZK off-chain y export de llamada al contrato | Convierte el paquete de voto en datos ABI-ready |
| `ReceiptService` | Firma y verifica recibos HMAC | Autoriza la consulta de estado sin sesion |

### 9.3 Configuracion y runtime por red

| Componente | Responsabilidad | Idea principal |
| --- | --- | --- |
| `RelayerRegistryService` | Carga y valida el JSON `chains[]`/`elections[]` | Fuente de verdad de lo configurado |
| `ElectionResolverService` | Resuelve `protocolElectionId` a red, contrato y bundle | Junta una eleccion con su chain |
| `SecretResolver` | Convierte `env:KEY` en secretos reales | El registry no contiene claves privadas |
| `ChainRuntimeManager` | Crea y mantiene un runtime por `chainRef` | No hay provider global |
| `ChainClient` | Adaptador EVM para una red concreta | Encapsula RPC, signer, ABI, preflight, broadcast y receipts |

### 9.4 Persistencia y workers

| Componente | Responsabilidad | Idea principal |
| --- | --- | --- |
| `VoteIntentStore` | Interfaz de persistencia del outbox | Permite probar casos de uso sin PostgreSQL real |
| `PostgresVoteIntentStore` | Implementacion SQL del outbox, nonces y locks | Donde viven durabilidad y coordinacion |
| `VoteOutboxWorker` | Procesa votos `queued` por `chainRef` | Firma y emite sin bloquear HTTP |
| `ConfirmationWatcher` | Consulta receipts de transacciones pendientes | Convierte `pending_confirmation` en `confirmed` o `reverted` |
| `VoteRecoveryService` | Reemite txs y rellena huecos de nonce | Recupera fallos ambiguos de RPC/mempool |

Flujo entre componentes:

```text
HTTP controller
  -> CastVote
     -> VoteValidator
     -> ElectionResolverService
        -> RelayerRegistryService
        -> vote-keys bundle
     -> VotePreparation
     -> VoteIntentStore/Postgres
     -> ReceiptService

Workers
  -> ChainRuntimeManager
     -> ChainClient
  -> VoteIntentStore/Postgres
```

## 10. Estructura De Ficheros

```text
src/
  app.ts / server.ts
  config/env.ts
  domain/
    types.ts
    errors.ts
  http/
    routes.ts
    vote.controller.ts
    vote-status.controller.ts
    ready.controller.ts
    stats.controller.ts
  services/
    chain-runtime-manager.service.ts
    chain-client.service.ts
    postgres-vote-intent-store.service.ts
    vote-outbox-worker.service.ts
    confirmation-watcher.service.ts
    vote-recovery.service.ts
    vote-preparation.service.ts
    vote-validator.service.ts
    receipt.service.ts
    relayer-registry.service.ts
    election-resolver.service.ts
    secret-resolver.service.ts
    vote-keys.service.ts
    crypto-core-loader.service.ts
  use-cases/
    cast-vote.ts
    get-vote-status.ts
  utils/
  types/
```

## 11. Estructuras De Datos Clave

### 11.1 `VoteSubmissionPayload`

Es el paquete que envia el cliente al Relayer.

```typescript
interface VoteSubmissionPayload {
  specVersion: string
  protocolElectionId: string
  merkleRoot: string
  nullifier: string
  tallyPublicKey: string
  ciphertexts: VoteCiphertext[]
  zkProof: string
}
```

La version actual del protocolo se obtiene desde `Shared/crypto/protocol.js`. En este estado del proyecto es `2`.

### 11.2 `vote_intents`

Tabla principal del outbox.

```sql
CREATE TABLE vote_intents (
  id UUID PRIMARY KEY,
  relayer_tx_id TEXT NOT NULL,
  protocol_election_id TEXT NOT NULL,
  chain_ref TEXT NOT NULL,
  chain_id BIGINT NOT NULL,
  election_address TEXT NOT NULL,
  nullifier TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL,
  tx_hash TEXT,
  raw_transaction TEXT,
  nonce BIGINT,
  signer_address TEXT,
  accepted_at TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ,
  block_number BIGINT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vote_intents_status_check
    CHECK (status IN ('queued', 'broadcasting', 'pending_confirmation', 'confirmed', 'reverted'))
)
```

Campos importantes:

| Campo | Uso |
| --- | --- |
| `relayer_tx_id` | Identidad estable de la operacion aunque en el futuro cambie el hash por repricing |
| `chain_ref` | Aisla trabajo por red |
| `chain_id` | Verifica seguridad EVM de la red esperada |
| `election_address` | Contrato destino |
| `payload` | Llamada al contrato ya preparada |
| `raw_transaction` | Permite reemitir sin volver a firmar |
| `nonce` | Permite recuperar y diagnosticar bloqueos EVM |

Indices importantes:

| Indice | Uso |
| --- | --- |
| `(protocol_election_id, nullifier)` unico | Bloquea duplicados antes de llegar al contrato |
| `relayer_tx_id` unico | Permite consultar una operacion estable |
| `(chain_ref, tx_hash)` unico parcial | Evita duplicar una transaccion emitida |
| `(chain_ref, status, created_at)` | Hace eficiente el polling de workers |
| `(chain_ref, status, updated_at)` | Hace eficiente el recovery |
| `(chain_ref, chain_id, signer_address, nonce)` parcial | Ayuda a diagnosticar y recuperar nonces concretos |

### 11.3 `relayer_nonce_state`

Tabla que controla el siguiente nonce por red y signer.

```sql
CREATE TABLE relayer_nonce_state (
  chain_ref TEXT NOT NULL,
  chain_id BIGINT NOT NULL,
  signer_address TEXT NOT NULL,
  next_nonce BIGINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (chain_ref, chain_id, signer_address),
  CONSTRAINT relayer_nonce_state_next_nonce_check CHECK (next_nonce >= 0)
)
```

Esto evita que dos votos intenten usar el mismo nonce. En EVM, los nonces son secuenciales por cuenta. Si se repite un nonce, una transaccion reemplaza o bloquea a otra.

### 11.4 Recibo firmado

El Relayer devuelve un recibo HMAC.

```typescript
interface SignedRelayerVoteAcceptance {
  receiptId: string
  txHash: string | null
  acceptedAt: string
  protocolElectionId: string
  nullifier: string
  signature: {
    algorithm: 'HMAC-SHA256'
    value: string
  }
}
```

El HMAC cubre `{ receiptId, acceptedAt, protocolElectionId, nullifier }` con JSON canonico. El recibo sirve para consultar estado sin sesion. Sin la firma correcta, el endpoint `POST /api/vote-status` rechaza la consulta.

## 12. Endpoints HTTP

| Endpoint | Uso |
| --- | --- |
| `GET /health` | Liveness del proceso |
| `GET /ready` | Readiness global: DB y redes operativas |
| `GET /api/chains/:chainRef/ready` | Estado de una red concreta |
| `GET /api/elections/:protocolElectionId/ready` | Estado end-to-end de una eleccion |
| `POST /api/votes` | Aceptar voto y devolver recibo |
| `POST /api/vote-status` | Consultar estado con recibo firmado |
| `GET /api/elections/:protocolElectionId/stats` | Leer `voteCount` del contrato |

### 12.1 `POST /api/votes`

Devuelve `202 Accepted` porque el voto queda aceptado y persistido, pero todavia no esta confirmado on-chain.

Errores principales:

| HTTP | Codigo | Causa |
| --- | --- | --- |
| 400 | `INVALID_PAYLOAD` | Payload mal formado |
| 422 | `VERIFICATION_FAILED` | Prueba ZK invalida |
| 503 | `CONFIGURATION_MISSING` | Eleccion o red no configurada |
| 503 | `CRYPTO_CORE_UNAVAILABLE` | WASM no disponible |

### 12.2 `POST /api/vote-status`

Usa POST porque el recibo incluye nullifier y no debe viajar en la URL. Las URLs quedan en historiales, proxies y logs.

### 12.3 Readiness de eleccion

Comprueba:

| Check | Motivo |
| --- | --- |
| Registry contiene la eleccion | El Relayer sabe donde publicar |
| Bundle ZK disponible | Puede verificar off-chain |
| RPC alcanzable | La red esta operativa |
| `chainId` coincide | Evita publicar en red equivocada |
| Contrato responde | La direccion configurada es valida |
| Signer con balance | Puede pagar gas |

El endpoint responde HTTP 200 incluso si `ready=false`. Asi el Backend distingue entre respuesta valida de no readiness y error real de comunicacion con el Relayer.

### 12.4 Taxonomia de errores

Los errores de dominio heredan de `RelayerError`. Cada uno tiene un codigo estable, un HTTP status y un mensaje publico seguro.

| Clase | HTTP | Codigo |
| --- | --- | --- |
| `InvalidPayloadError` | 400 | `INVALID_PAYLOAD` |
| `VerificationError` | 422 | `VERIFICATION_FAILED` |
| `InvalidReceiptError` | 403 | `INVALID_RECEIPT` |
| `BlockchainRejectedError` | 502 | `BLOCKCHAIN_REJECTED` |
| `BlockchainUnavailableError` | 503 | `BLOCKCHAIN_UNAVAILABLE` |
| `VoteStatusNotFoundError` | 404 | `VOTE_STATUS_NOT_FOUND` |
| `CryptoCoreUnavailableError` | 503 | `CRYPTO_CORE_UNAVAILABLE` |
| `ConfigurationMissingError` | 503 | `CONFIGURATION_MISSING` |

## 13. Decisiones De Diseno

### 13.1 Sin provider global

Un provider global serviria para una sola red. El producto necesita soportar una red premium dedicada por eleccion y una red free compartida futura. Por eso cada `chainRef` tiene su propio `ChainClient`, estado de health, backoff y signer.

### 13.2 Secretos con `env:VAR`

El registry guarda referencias, no claves privadas. Ejemplo: `env:PREMIUM_RELAYER_PRIVATE_KEY`. El proceso resuelve la variable en runtime. En el futuro se puede implementar `vault:` o `kms:` sin cambiar el formato conceptual del registry.

### 13.3 Verificacion ZK off-chain antes de gastar gas

El contrato verifica la prueba on-chain, pero el Relayer tambien la verifica antes si tiene `voteKeysBundle`. Esto evita pagar gas por votos claramente invalidos.

### 13.4 Preflight con `eth_call`

Antes de firmar y emitir, el worker simula la llamada al contrato. Si el contrato rechazaria el voto, se marca como `reverted` sin gastar una transaccion real.

### 13.5 Advisory locks de PostgreSQL

Se usan locks de PostgreSQL para serializar trabajos sensibles por cadena, especialmente confirmacion, recovery y nonces. Es una solucion simple y comun mientras PostgreSQL ya es dependencia obligatoria.

### 13.6 Gap filling de nonces

Si falta el nonce 5, el nodo no aceptara bien el nonce 6. El recovery detecta huecos y puede reemitir una transaccion existente o enviar una auto-transferencia de 0 ETH para consumir el nonce bloqueado.

### 13.7 Hot reload por `SIGHUP`

La recarga no muta un provider global. Relee el registry, compara redes y reconcilia runtimes:

| Cambio | Accion |
| --- | --- |
| Red nueva | Crea runtime |
| Red modificada | Reconstruye client |
| Red eliminada sin trabajo | Elimina runtime |
| Red eliminada con trabajo activo | La deja `disabled` para no perder trazabilidad |

## 14. Seguridad

Garantias actuales:

| Garantia | Como se consigue |
| --- | --- |
| No se guardan claves privadas en registry | `relayerKeyRef` apunta a variables de entorno |
| Payload estricto | Validacion estructural antes de preparar el voto |
| Pruebas invalidas no gastan gas | Verificacion ZK off-chain |
| Doble voto bloqueado | Indice unico en BD y nullifier on-chain |
| Consulta de estado protegida | Recibo HMAC obligatorio |
| Replay entre redes mitigado | Verificacion de `chainId` antes de operar |
| Fallos por red aislados | Workers y backoff por `chainRef` |

Deuda conocida:

| Deuda | Riesgo | Mejora |
| --- | --- | --- |
| Clasificacion de errores RPC por strings | Fragil entre clientes EVM | Tests de integracion con Besu y Hardhat |
| WASM sin hash verificado en runtime | Riesgo de integridad en release | Verificar hash del binario cargado |
| Sin rate limiting interno | Abuso HTTP si no hay proxy | Nginx/API gateway/Cloudflare o middleware dedicado |
| Una sola instancia principal | Escalado limitado | Particionado por chain o workers separados |

## 15. Evaluacion De Profesionalidad

El diseno es profesional para el MVP porque:

- Usa outbox transaccional, patron comun en sistemas de pagos y mensajeria fiable.
- No bloquea HTTP en llamadas RPC lentas.
- Aisla redes por `chainRef`.
- Gestiona nonces de forma durable.
- No persiste claves privadas.
- Tiene readiness por red y por eleccion.
- Permite premium dedicado y free compartido sin duplicar codigo.

Lo que falta para produccion de mayor escala:

- Observabilidad mas completa con metricas.
- Estrategia formal multi-instancia.
- Hash/integridad del WASM cargado.
- Rate limiting propio o documentacion obligatoria del proxy.
- Tests end-to-end recurrentes contra Besu real.

## 16. Relacion Con Hyperledger Besu

El Relayer no implementa blockchain ni depende de APIs internas de Hyperledger Besu. Habla con un nodo JSON-RPC compatible con EVM y con un contrato Solidity mediante ABI. En premium, el nodo que hay detras de ese RPC es Hyperledger Besu en una red privada con QBFT y WireGuard.

Matiz importante: el Relayer si sabe que habla con una red EVM, porque firma transacciones EVM, usa `chainId`, gestiona nonces EVM, llama metodos `eth_*` y codifica `VotingContract.castVote(...)` con ABI Solidity. Lo que no sabe ni necesita saber es si el cliente concreto es Besu, Hardhat, Geth u otro cliente compatible, siempre que exponga el comportamiento RPC esperado.

El Relayer necesita del RPC EVM:

| Necesidad | Metodo |
| --- | --- |
| Verificar red correcta | `eth_chainId` |
| Simular voto | `eth_call` |
| Consultar nonce | `eth_getTransactionCount(pending)` |
| Emitir tx | `eth_sendRawTransaction` via ethers |
| Confirmar | `eth_getTransactionReceipt` |
| Leer contador | `voteCount()` del contrato |

Por eso, en el documento conviene decir "red EVM por RPC" cuando se habla del Relayer, y "Besu" cuando se habla del despliegue premium concreto. El ciudadano no habla con Besu ni con ningun RPC: solo habla con el Relayer por HTTP.

## 17. Estado Actual Del Modulo

Estado positivo:

- Runtime multi-red implementado.
- Registry v2 implementado.
- Outbox en PostgreSQL implementado.
- Workers de broadcast, confirmacion y recovery implementados.
- Readiness por cadena y eleccion implementada.
- Tests del Relayer cubren registry, resolver, chain client, receipts y preparacion.

Limitaciones conocidas:

- El Backend todavia conserva usos de `BESU_RPC_URL` global en algunas rutas de lectura/anclaje.
- El plan free esta soportado por arquitectura del Relayer, pero no es producto operativo completo.
- La operacion premium todavia depende de runbooks/scripts en varias fases.

## 18. Criterios De Aceptacion Del Diseno

- Un voto aceptado por HTTP queda persistido antes de responder.
- Una caida temporal del RPC no pierde votos aceptados.
- Una red caida no bloquea otras redes.
- Premium usa red dedicada por eleccion.
- Free puede compartir red en el futuro.
- No existe provider global en el Relayer.
- Las claves privadas no aparecen en registry ni BD.
- El Backend puede usar readiness por eleccion antes de abrir votacion.
- El ciudadano puede consultar estado solo con recibo firmado.

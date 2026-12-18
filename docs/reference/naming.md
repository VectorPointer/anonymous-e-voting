# Naming, Identidades y Producto

## 0. Estatus

Este documento es la fuente de verdad para nombres de negocio, identificadores, planes de producto y personalizaciones.

No sustituye a [`voting-protocol.md`](./voting-protocol.md). Ese documento sigue gobernando el protocolo criptografico. Este documento gobierna como se nombran esos conceptos en Backend, Frontend, CA, Relayer, DevOps, documentacion y APIs.

Regla de gobierno:

- Si el codigo usa un nombre ambiguo, este documento define el nombre objetivo.
- Si una documentacion antigua contradice este documento, gana este documento.
- Los cambios se aplican de forma rompiente cuando el repo aun no necesita compatibilidad con datos antiguos.
- `free` y `premium` se consideran nombres historicos de producto, no el modelo final de arquitectura.

## 1. Problema Que Corrige

Hoy hay conceptos que cambian de nombre segun el modulo:

| Concepto real | Nombres vistos |
| --- | --- |
| Eleccion como entidad del portal | `id`, `electionId`, `portalElectionId` |
| Eleccion dentro del protocolo criptografico | `voteId`, `electionId`, `voteIdBytes` |
| Red EVM operacional | `chainRef`, `chainId`, `tier`, `BESU_RPC_URL` |
| Plan comercial | `tier`, `free`, `premium` |
| Aislamiento tecnico de blockchain | `free`, `premium`, red compartida, red dedicada |

Esta mezcla es peligrosa porque `electionId` puede significar UUID del portal en una ruta, identificador criptografico en un bundle, o parametro on-chain en el contrato.

## 2. Nombres Canonicos De Identidad

### 2.1 `portalElectionId`

`portalElectionId` es la eleccion como objeto de negocio del portal.

Formato:

- UUID.
- Se usa en rutas administrativas, permisos, roles, jobs, carpetas de artefactos y referencias humanas.

Ejemplos de uso correcto:

- `GET /api/elections/:portalElectionId`
- `user_election_roles.portal_election_id`
- `artifacts/elections/<portalElectionId>/...`
- `premium-<portalElectionId>` como parte de un `chainRef` generado.

Regla:

- El UUID del portal MUST llamarse `portalElectionId` en contratos entre modulos.
- En codigo interno de tablas puede seguir existiendo `elections.id`, pero al salir del modulo debe serializarse como `portalElectionId` si convive con otros identificadores.

### 2.2 `protocolElectionId`

`protocolElectionId` es la eleccion dentro del protocolo criptografico.

Formato:

- `0x` + 32 bytes hex.
- Elemento de campo usado por `crypto-core`, circuitos, nullifiers, commitments, snapshots, relayer y contrato.

Nombres no canonicos:

| Nombre | Estado |
| --- | --- |
| `voteId` | No se usa en contratos de aplicacion ni ABI actual. |
| `electionId` en Relayer | No se usa en contratos HTTP/registry nuevos; el nombre canonico es `protocolElectionId`. |
| `voteIdBytes` | Aceptable solo en codigo criptografico cuando el valor ya esta serializado a bytes. |

Regla:

- El valor criptografico MUST llamarse `protocolElectionId` en nuevas APIs y nuevos tipos compartidos.
- `voteId` NO debe introducirse en codigo nuevo.
- `electionId` NO debe usarse en codigo nuevo si puede confundirse con `portalElectionId`.

### 2.3 `chainId`

`chainId` es exclusivamente el identificador EVM de una red.

Formato:

- Numero entero positivo.
- Se lee con `eth_chainId`.
- Se firma en transacciones EVM para evitar replay entre redes.

Regla:

- `chainId` MUST NOT usarse para identificar una eleccion.
- `chainId` MUST NOT usarse como clave operacional unica del producto.

### 2.4 `chainRef`

`chainRef` es la identidad operacional interna de una red.

Formato:

- String estable controlado por ISEGO.
- Ejemplos: `shared-main`, `dedicated-<portalElectionId>`, `premium-<portalElectionId>` durante transicion.

Regla:

- Workers, readiness, nonces, registry y health MUST operar por `chainRef`.
- `chainRef` puede contener `portalElectionId`, pero no es lo mismo que `portalElectionId`.

## 3. Regla Para `electionId`

`electionId` queda como nombre restringido.

Uso permitido:

- Dentro de la especificacion criptografica existente, donde historicamente significa identificador de protocolo.
- En ABIs o estructuras externas ya publicadas si cambiarlas rompe compatibilidad inmediata.
- En parametros de librerias de terceros o codigo generado.

Uso prohibido en codigo nuevo:

- Como parametro de ruta si representa el UUID del portal.
- Como nombre de variable si el fichero tambien maneja `protocolElectionId` o `portalElectionId`.
- Como campo de respuesta si puede ser consumido por Frontend o Relayer sin contexto.

Regla practica:

- Si es UUID: `portalElectionId`.
- Si es `0x` + 32 bytes: `protocolElectionId`.
- Si es EVM: `chainId`.
- Si es red operacional: `chainRef`.

## 4. Modelo Canonico De Producto

El producto no debe depender de un enum rigido `free | premium` para expresar todo.

El modelo objetivo separa tres cosas:

| Dimension | Nombre canonico | Ejemplos |
| --- | --- | --- |
| Paquete comercial | `productEdition` | `starter`, `enterprise` |
| Capacidades contratadas | `capabilities` | `dedicatedChain`, `externalValidators`, `advancedAudit` |
| Perfil tecnico de blockchain | `chainProfile` | `shared`, `dedicated` |

### 4.1 `productEdition`

`productEdition` es una etiqueta comercial. Sirve para precios, UI y billing.

Valores iniciales recomendados:

- `starter`: gratis o simple.
- `enterprise`: pago, auditable y ampliable.

Regla:

- La logica tecnica no debe hacer muchos `if productEdition === ...`.
- La edicion debe resolverse a capacidades y limites.

### 4.2 `capabilities`

`capabilities` describe lo que una organizacion puede usar.

Ejemplos:

- `dedicatedChain`
- `sharedChain`
- `externalValidators`
- `advancedAuditPortal`
- `customBranding`
- `customVoterAccess`
- `managedTrustees`
- `bringYourOwnTrustees`
- `prioritySupport`
- `customRetention`

Regla:

- Una funcionalidad nueva debe colgar de una capability, no de una rama por cliente.
- Las capabilities deben poder activarse por tenant, organizacion o eleccion.

### 4.3 `chainProfile`

`chainProfile` describe el despliegue tecnico de blockchain.

Valores iniciales:

- `shared`: varias elecciones pueden compartir red.
- `dedicated`: una eleccion obtiene red dedicada.

Regla:

- `shared` y `dedicated` no son planes comerciales. Son perfiles tecnicos.
- Una edicion comercial puede mapear por defecto a un perfil, pero el codigo debe consultar `chainProfile` o capability, no el nombre comercial.

## 5. Personalizacion Sin Ramas Por Cliente

La personalizacion debe hacerse por composicion, no por forks.

Modelo objetivo:

```text
Core estable
  + capabilities
  + limites
  + modulos opcionales
  + configuracion por tenant
  + hooks controlados
```

Reglas:

- No crear ramas permanentes por cliente.
- No meter `if clientName === ...` en dominio.
- No duplicar flujos completos para un cliente.
- Si algo es reusable, debe ser modulo o capability.
- Si algo es realmente unico, debe vivir como configuracion, adaptador o integracion externa con contrato claro.

## 6. Mapeo Historico A Objetivo

| Historico | Objetivo canonico | Comentario |
| --- | --- | --- |
| `elections.id` | `portalElectionId` al serializar | La columna puede seguir llamandose `id` internamente |
| `voteId` | `protocolElectionId` | Sin alias temporal en APIs de aplicacion |
| `ElectionPublicBundle.electionId` | `protocolElectionId` | Campo retirado del bundle de aplicacion |
| Relayer registry `electionId` | `protocolElectionId` | Registry actual usa el nombre canonico |
| `tier` | `productEdition` | No debe expresar capacidades tecnicas completas |
| `CHAIN_TIERS` | `CHAIN_PROFILES` | `shared | dedicated` |
| `premium` como red dedicada | `chainProfile=dedicated` | La palabra premium queda para comercial legacy |
| `free` como red compartida | `chainProfile=shared` | La palabra free queda para comercial legacy |

## 7. Orden De Aplicacion Recomendado

1. Fijar nombres en `Shared` y `docs/reference/naming.md`.
2. Cambiar esquemas y DTOs de forma directa a `portalElectionId` y `protocolElectionId`.
3. Cambiar codigo interno modulo a modulo.
4. Cambiar rutas y contratos HTTP sin aliases de compatibilidad.
5. Regenerar bases de datos y artefactos de demo.

La prioridad es eliminar ambiguedad. Si se rompe una base de datos local o un artefacto antiguo, se regenera.

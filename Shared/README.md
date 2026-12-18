# Shared

## Fuente de verdad

El protocolo de voto de este repo lo fija `../docs/reference/voting-protocol.md`.
`Shared/` no sustituye esa especificacion: hoy concentra utilidades comunes e invariantes tecnicos que varios modulos reutilizan para no divergir en serializacion, hashing, hex o parametros fijos del circuito.

## Que es este modulo

`Shared/` es un paquete privado ESM con utilidades compartidas entre CA, Backend y Frontend.

Su objetivo actual es evitar que cada modulo reinvente por su cuenta:
- la version del protocolo;
- la forma canonica del snapshot congelado;
- la serializacion JSON estable usada para hashear o firmar artefactos;
- la normalizacion de elementos de campo BN254 en hex;
- el pipeline de compilacion cacheada de `crypto-core` para Node y Web.

## Que tiene hoy

- `crypto/protocol.js`
  - expone `PROTOCOL_SPEC_VERSION`;
  - construye el nombre y la ruta del snapshot congelado;
  - define `buildFrozenCensusSnapshot(...)`.
- `crypto/contracts.js`
  - concentra contratos de datos publicos compartidos entre modulos;
  - define `ElectionPublicBundle`, `RegistrationAccessResponse`, `RegisterCommitmentResponse` y `VoteReceipt`.
- `crypto/canonical-json.js`
  - expone `stableStringify(...)`;
  - expone `sha256Hex(...)`.
- `crypto/hex.js`
  - valida hex canonico de 32 bytes;
  - convierte entre bytes little-endian y hex de campo;
  - deduplica y ordena listas de commitments.
- `crypto/node-build.js`
  - resuelve el `specId` del circuito fijo compartido;
  - carga el runtime Node precompilado desde `Circuit-ZK/crypto-core/pkg/node`.
- `package.json`
  - marca el paquete como privado y `type: module`.

## Como se usa hoy

### CA

La CA importa desde aqui:
- `buildFrozenCensusSnapshot(...)` y `buildFrozenCensusArtifactParts(...)` para publicar el snapshot;
- `stableStringify(...)` y `sha256Hex(...)` para fijar y hashear artefactos;
- `normalizeFieldHex32(...)` para commitments y `protocolElectionId`.

### Backend

El Backend importa desde aqui:
- `PROTOCOL_SPEC_VERSION` para bundle y artefactos;
- `buildFrozenCensusArtifactPath(...)` para publicar `snapshotUrl`;
- `stableStringify(...)` y `sha256Hex(...)` para `bundleHash` y `cryptoFingerprint`;
- `normalizeHex(...)`, `flattenFieldHexList(...)` y conversiones de campo;
- `FIXED_CRYPTO_BUILD_SPEC` y `loadPrebuiltCryptoCore(...)` para reutilizar el mismo runtime fijo.

### Frontend

El Frontend importa desde aqui:
- `PROTOCOL_SPEC_VERSION` para sus tipos y validaciones;
- conversiones `bytes <-> field hex` para interoperar con `crypto-core`;
- `flattenFieldHexList(...)` para reconstruir el Merkle tree desde el snapshot.

## Decisiones de implementacion relevantes

- `PROTOCOL_SPEC_VERSION` vive en un solo punto y hoy vale `"2"`.
- `buildFrozenCensusSnapshot(...)` valida `portalElectionId`, `protocolElectionId`, profundidad y lista de commitments.
- `normalizeFieldHexList(...)` obliga a que los commitments:
  - sean hex canonicos de 32 bytes;
  - no tengan duplicados;
  - queden ordenados lexicograficamente.
- `stableStringify(...)` ordena las claves de los objetos antes de serializar, para que hash y firma no dependan del orden accidental de propiedades.
- `FIXED_CRYPTO_BUILD_SPEC` fija `MAX_CANDIDATES`, profundidad Merkle y votos por votante en un solo punto compartido.
- `node-build.js` ya no compila Rust en caliente: solo resuelve el `specId` del circuito fijo y carga el runtime precompilado.

## Desarrollo

Este paquete no tiene scripts propios ni se publica en npm. Se consume por import relativo desde otros modulos.

Si cambias algo aqui, revisa al menos estos consumidores:
- `../CA/src/services/census-freeze.service.ts`
- `../CA/src/services/registration.service.ts`
- `../Backend/src/services/elections/election-public.ts`
- `../Backend/src/services/crypto/crypto-build.service.ts`
- `../Frontend/src/lib/crypto/runtime.ts`
- `../Frontend/src/use-cases/fetch-merkle-path.ts`

## Estado respecto a la especificacion canonica

Ya alineado con `../docs/reference/voting-protocol.md`:
- hay una `specVersion` comun a varios modulos;
- el snapshot congelado tiene una construccion compartida y no ambigua;
- la normalizacion de valores de campo y la serializacion para hashing ya no dependen de cada servicio por separado.

Pendiente o incompleto:
- `Shared/` aun no define por si solo el protocolo completo;
- los contratos puramente criptograficos siguen viviendo en `Circuit-ZK/crypto-core`;
- parte de la semantica del protocolo sigue repartida entre Backend, Frontend y `Circuit-ZK/crypto-core`.

## Archivos clave

- `crypto/protocol.js`
- `crypto/contracts.js`
- `crypto/canonical-json.js`
- `crypto/hex.js`
- `crypto/node-build.js`
- `package.json`

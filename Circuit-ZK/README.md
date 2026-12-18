# Circuit-ZK

## Fuente de verdad

El protocolo de voto de este repo lo fija `../docs/reference/voting-protocol.md`.
Este README explica que implementa hoy `Circuit-ZK/`, como esta dividido y por que existe dentro de la arquitectura. Si un detalle de este README contradice la especificacion, gana la especificacion.

## Que es este modulo

`Circuit-ZK/` es la implementacion criptografica del sistema. Aqui viven:
- la semantica de `commitment` y `nullifier` por eleccion;
- el Merkle tree y el `MerklePath` usados por el votante;
- el circuito Groth16 que prueba pertenencia al censo y validez del voto cifrado;
- el cifrado ElGamal sobre Baby JubJub;
- los helpers de tally umbral;
- el contrato Solidity que verifica la prueba y acumula ciphertexts.

En la arquitectura actual, este modulo es la referencia tecnica mas cercana a "como funciona de verdad la criptografia".

Los contratos on-chain canonicos viven en `../Blockchain/contracts/`. Como Hardhat v3 no permite compilar fuentes fuera del proyecto, este modulo sincroniza una copia tecnica temporal en `Circuit-ZK/.generated/contracts/` justo antes de compilar, probar o desplegar.


## Que tiene hoy

- Un crate Rust `crypto-core` con `primitives.rs`, `merkle.rs`, `wasm_api.rs` y `tally.rs`.
- Derivacion separada por dominio para `commitment` y `nullifier` usando etiquetas `pti.commitment.v1` y `pti.nullifier.v1`.
- Parametros estructurales fijados en compilacion: `NUM_CANDIDATES`, `MERKLE_TREE_DEPTH` y `VOTES_PER_VOTER`.
- Un circuito Groth16 que prueba, en una sola ZK:
  - conocimiento del secreto del votante;
  - inclusion del `commitment` en el `merkleRoot`;
  - `nullifier` correcto para la eleccion;
  - ballot valido;
  - ciphertexts correctos respecto a la clave publica de tally.
- Una API WASM para navegador y Node, consumida por Frontend y Backend.
- Un contrato canonico en `../Blockchain/contracts/VotingContract.sol` que verifica la prueba, evita nullifiers repetidos y acumula ciphertexts homomorficamente.
- Tests Rust, tests de contrato con Hardhat y un test de integracion que usa `crypto-core` real para generar una prueba y enviarla al contrato.
- Benchmarks y scripts de flamegraph para medir setup, proving, verify y tally.

## Como esta organizado

- `crypto-core/src/lib.rs`: panorama general, exportaciones y constantes globales.
- `crypto-core/src/primitives.rs`: parsing canonico de campo BN254, Baby JubJub, hash MiMC y derivaciones de `commitment` / `nullifier`.
- `crypto-core/src/merkle.rs`: construccion del arbol, `root()` y `membership_path()` con profundidad fija.
- `crypto-core/src/wasm_api.rs`: API publica WASM, circuito Groth16, serializacion de bundles y export del verifier Solidity.
- `crypto-core/src/tally.rs`: cifrado ElGamal, suma homomorfica, Shamir, Lagrange y descifrado del agregado.
- `../Blockchain/contracts/VotingContract.sol`: verificacion on-chain y tally parcial.
- `test/integrationApi.test.js`: integracion `crypto-core` real + verifier generado + contrato.
- `test/votingContract.test.js`: invariantes del contrato con `MockGroth16Verifier`.

## API WASM principal

### Identidad y censo

- `Identity.create()`: genera la identidad local del votante en memoria WASM.
- `Identity.seal(passphrase)`: exporta un blob cifrado con Argon2id + XChaCha20-Poly1305 para persistirlo.
- `Identity.fromEncrypted(blob, passphrase)`: rehidrata una identidad desde ese blob cifrado.
- `Identity.commitmentForElection(voteIdBytes)`: deriva el commitment por eleccion.
- `Census.create(commitmentsFlat)`: construye el arbol Merkle a partir de commitments canonicos.
- `Census.root()`: devuelve la raiz.
- `Census.getPath(index)`: devuelve el `MerklePath` para una hoja.
- `MerklePath.toJson()`: serializa siblings y posiciones para consumo JS.
- `MerklePath.fromBundle(...)`: rehidrata un path desde datos ya persistidos.
- `crypto-core/identity-store`: helper browser-only para guardar/cargar blobs sellados en `IndexedDB`.

### Preparacion de voto

- `ElectionPackage.create(voteIdBytes, merklePath, voteKeysBundle)`: empaqueta el contexto criptografico de una eleccion.
- `VoteSetup.create(tallyPkBytes)`: genera el bundle de claves Groth16 de voto.
- `Contract.generateVerifier(voteKeysBundle)`: exporta el verifier Solidity compatible con ese bundle.
- [`VOTE_KEYS_BUNDLE_FORMAT.md`](./VOTE_KEYS_BUNDLE_FORMAT.md): formato binario actual de `vote-keys.bundle`.

### Prueba y envio

- `Vote.prove(identity, ballot, electionPackage)`: genera el `VotePacket` final.
- `Vote.verify(votePacket, electionPackage)`: comprueba localmente la prueba antes de enviarla.
- `VotePacket.publicInputs()`, `proof()`, `encryptedBallot()`, `merkleRoot()`, `nullifier()` y el identificador de protocolo: acceso a los componentes publicos.
- `VotePacket.exportContractCall()`: helper de encoding para contratos; no define un segundo protocolo.

### Tally

- `Tally.generateKeyPair()`: genera clave privada y publica de tally.
- `Tally.splitSecretKey(sk, t, n)`: reparte la secreta con Shamir.
- `Tally.computeLagrangeCoeffs(authIndicesFlat)`: calcula los coeficientes para combinar shares.
- `Tally.decrypt(sumsFlat, skTallyBytes, maxVoters)`: descifra el agregado y devuelve los contadores.

## Parametros estructurales del circuito

`crypto-core/build.rs` genera constantes a partir de variables de entorno:

```bash
NUM_CANDIDATES=4 MERKLE_TREE_DEPTH=10 VOTES_PER_VOTER=1 cargo build --release
```

Consecuencias practicas:
- cambiar cualquiera de esos valores obliga a recompilar;
- el verifier y el `vote-keys.bundle` deben regenerarse;
- el mismo WASM solo es reutilizable entre elecciones que compartan esos parametros estructurales.

## Contrato on-chain actual

`../Blockchain/contracts/VotingContract.sol` hace hoy lo siguiente:
- fija en constructor `owner`, `verifier`, `electionId`, `merkleRoot`, `snapshotHash`, ventana de votacion, `k`, `tallyPk`, `threshold` y autoridades;
- `castVote(...)` comprueba ventana de votacion, `merkleRoot`, `electionId`, nullifier no usado y validez de la prueba Groth16;
- valida que `tallyPk`, cada punto `R` y `C`, y cada partial decryption esten en la curva Baby JubJub y en su subgrupo primo antes de usarlos;
- `submitPartialDecrypt(...)` solo se acepta cuando la ventana ya ha cerrado;
- `finalizeTally(...)` combina shares con coeficientes de Lagrange y deja `messagePoints` listos para recuperar el conteo off-chain.

El contrato no guarda votos en claro; acumula ciphertexts y publica el resultado de la combinacion final como puntos del grupo.

## Desarrollo

Comandos utiles:

```bash
npm run setup
npm run doctor
npm run compile
npm run test:rust
npm run test:contracts
npm run test:integration-api
npm run bench:vote-pipeline
npm run bench:component-costs
npm run flamegraph:vote-pipeline
npm run flamegraph:component-costs
npm run flamegraph:bench -- vote_pipeline
npm run flamegraph:bench -- component_costs
```

Notas de entorno:
- Hardhat 3 requiere un Node compatible (`22.10+`, `24.x` o `26.x`).
- Si tu Node local no encaja, los scripts de Hardhat pueden delegar en Docker.
- Para reconstruir el paquete Node/Web de `crypto-core` hacen falta `cargo`, `wasm-pack` y `wasm-bindgen-cli`.
- `cargo-audit` y `cargo-geiger` no son necesarios para compilar ni testear el modulo; solo para auditoria local opcional.
- `npm run setup` prepara el modulo desde Node/npm. Si quieres forzar tambien las herramientas de auditoria Rust, usa `PTI_INSTALL_RUST_SECURITY_TOOLS=1 npm run setup`.
- `./setup.sh` sigue existiendo como wrapper de compatibilidad para entornos donde primero hay que activar o instalar Node.
- Los flamegraphs se guardan en `crypto-core/benches/flamegraph/<bench>/` como `flamegraph.svg` y `perf.data`.

## Estado respecto a la especificacion canonica

Ya alineado con `../docs/reference/voting-protocol.md`:
- `commitment` y `nullifier` son por eleccion y usan separacion de dominio;
- el `MerklePath` se calcula fuera del circuito y la ZK solo prueba que reconstruye el `merkleRoot`;
- el voto sale cifrado del cliente y la prueba queda ligada a `merkleRoot`, `nullifier`, `protocolElectionId` y ciphertexts;
- no aparece `signal` como dependencia esencial del flujo actual;
- el contrato acumula ciphertexts y no votos en claro.

Pendiente o incompleto:
- `snapshotHash` queda anclado en el constructor, pero el contrato no lo usa para una verificacion adicional durante `castVote(...)` ni para cerrar el resultado final on-chain;
- no hay prueba de correccion de los decrypt-shares de trustees;
- la recuperacion del numero final de votos sigue siendo off-chain a partir de `messagePoints`;
- el cierre canónico del resultado sigue siendo minimalista: el contrato finaliza el tally, pero no publica un `resultsHash` final on-chain.

## Archivos clave

- `crypto-core/src/lib.rs`
- `crypto-core/src/primitives.rs`
- `crypto-core/src/merkle.rs`
- `crypto-core/src/tally.rs`
- `crypto-core/src/wasm_api.rs`
- `crypto-core/build.rs`
- `../Blockchain/contracts/VotingContract.sol`
- `test/integrationApi.test.js`
- `test/votingContract.test.js`

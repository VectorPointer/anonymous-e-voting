# Frontend

## Fuente de verdad

El protocolo de voto de este repo lo fija `../docs/reference/voting-protocol.md`.
Este README describe lo que existe hoy en `Frontend/`, como esta montado y por que existe. Si un detalle documental contradice la especificacion, gana la especificacion.

## Que es este modulo

`Frontend/` es a la vez:
- la SPA de portal para admins, auditores y usuarios ISEGO;
- el cliente local del votante, donde nacen el secreto `s`, el `commitment`, el `nullifier`, el `MerklePath` y la prueba ZK.

Esto es importante: segun la arquitectura canonica, el navegador es la frontera donde se ejecutan las partes sensibles del protocolo. Este modulo no es solo UI; tambien es el runtime criptografico del votante.

## Distincion importante: `portalElectionId` vs `protocolElectionId`

- La ruta visible `/e/:electionId` contiene el UUID del portal; en contratos internos se llama `portalElectionId`.
- El bundle publico trae `protocolElectionId`, el identificador criptografico canonico de la eleccion.
- El almacenamiento local se indexa por `portalElectionId`, pero `crypto-core` usa `protocolElectionId` para commitment, nullifier y prueba.

## Que tiene hoy

- Una SPA Vite + React con rutas publicas de votante y rutas autenticadas de workspace.
- Login y registro ISEGO para portal y administracion.
- Dashboard unificado por roles.
- Pantallas de administracion para crear elecciones, subir el censo, gestionar equipo y mover la eleccion por sus estados.
- Flujo de votante sin login ISEGO obligatorio, guiado por el estado publico de la eleccion.
- Carga dinamica de `crypto-core` (`js` + `wasm`) con verificacion de hash antes de ejecutar el modulo en el navegador.
- Almacenamiento local en IndexedDB con:
  - secreto cifrado con `PBKDF2 + AES-GCM` y PIN;
  - `commitment` publico;
  - `MerklePath` cacheado;
  - recibo local del voto.
- Casos de uso separados para registrar votante, reconstruir el path local y emitir el voto.
- Verificacion local del `VotePacket` antes de enviarlo al relayer.

## Como esta organizado

- `src/router.tsx`: mapa de rutas de portal, admin, auditor y votante.
- `src/main.tsx`: bootstrap React, Query Client y refresco automatico de sesion ISEGO en `401`.
- `src/clients/*.ts`: clientes HTTP tipados para Backend, CA y Relayer.
- `src/use-cases/voter-register.ts`: acceso al registro, generacion local de secreto y alta del commitment.
- `src/use-cases/fetch-merkle-path.ts`: descarga del snapshot, verificacion del hash y reconstruccion local del `MerklePath`.
- `src/use-cases/cast-vote.ts`: rehidratacion del secreto, construccion del ballot, prueba local y envio al relayer.
- `src/lib/crypto/*.ts`: runtime de `crypto-core`, verificacion de artefactos y builders de objetos WASM.
- `src/lib/storage.ts`: secreto cifrado, `MerklePath` y recibos en IndexedDB.
- `src/pages/admin/*.tsx`: workspace operativo del administrador.
- `src/pages/voter/*.tsx`: entrada publica del votante, registro, path, voto y verificacion local.

## Flujos principales

### 1. Flujo de administracion

1. El usuario entra por login o registro ISEGO.
2. Crea o edita una eleccion desde el workspace.
3. Sube el censo CSV al Backend; el Backend lo reenvia a la CA.
4. Cuando la eleccion pasa a `REGISTRATION`, el votante ya puede autenticarse con `user + code`.
5. Al abrir `VOTING`, el Backend exige que el freeze del censo ya haya producido `merkleRoot` y `snapshotHash`.

### 2. Flujo de registro del votante

1. El votante entra por `/e/:electionId`.
2. Durante `REGISTRATION`, `voter-register.ts` pide acceso a la CA con `user + code`.
3. El Frontend descarga el `ElectionPublicBundle` del Backend.
4. `loadCryptoCoreRuntime(...)` descarga `crypto_core.js` y `crypto_core_bg.wasm`, comprueba sus hashes y solo entonces inicializa el runtime.
5. `Identity.create()` genera el secreto local `s`.
6. `Identity.commitmentForElection(...)` deriva el commitment por eleccion.
7. La CA registra el commitment.
8. El secreto se cifra localmente con un PIN y se guarda junto al `cryptoFingerprint` de la eleccion.

### 3. Reconstruccion local del `MerklePath`

1. `fetch-merkle-path.ts` vuelve a pedir el bundle publico.
2. Descarga el snapshot desde `snapshotUrl` y verifica `snapshotHash`.
3. Busca el `commitment` almacenado localmente dentro del snapshot anonimo.
4. Reconstruye el arbol con `Census.create(...)` y obtiene el path con `getPath(index)`.
5. Guarda el `MerklePath` en IndexedDB sin cifrar, porque no es secreto.

### 4. Emision del voto

1. `cast-vote.ts` carga el bundle publico, el secreto cifrado y el `MerklePath` local.
2. Comprueba que el `cryptoFingerprint` no ha cambiado desde el registro.
3. Crea `ElectionPackage` con `electionId` criptografico, path y `vote-keys.bundle`.
4. Construye el ballot one-hot localmente.
5. `Vote.prove(...)` cifra el voto y genera la prueba ZK en el navegador.
6. `Vote.verify(...)` valida localmente el paquete antes de enviarlo.
7. El payload enviado al relayer contiene `specVersion`, `electionId`, `merkleRoot`, `nullifier`, `ciphertexts` y `zkProof`.
8. Si el relayer acepta, el Frontend guarda un recibo local firmado con `nullifier`, `merkleRoot`, `txHash`, `acceptedAt` y la `signature` HMAC del relayer.

## Interfaces y artefactos que consume

### Backend

- Auth, dashboard, users y CRUD de elecciones.
- `GET /api/elections/:id/public-bundle` como fuente de verdad del cliente de voto.
- `POST /api/elections/:id/census`, `freeze`, `freeze-census`, `open`, `close` y `publish-results` para el workspace admin.

### CA

- `POST /api/elections/:id/registration-access`
- `POST /api/elections/:id/register`

### Relayer

- `POST <relayerUrl>/api/votes`
- `POST <relayerUrl>/api/vote-status`

### Artefactos verificados localmente

- `ElectionPublicBundle`
- `crypto_core.js`
- `crypto_core_bg.wasm`
- `vote-keys.bundle`
- snapshot congelado del censo

## Desarrollo

Variables principales en `.env.example`:
- `VITE_BACKEND_URL`
- `VITE_CA_URL`

Comandos utiles:

```bash
./dev.sh start
./dev.sh stop
./dev.sh restart
./dev.sh status
./dev.sh logs

npm run build
npm run check
npm run lint
npm run preview
```

Por defecto la app corre en `http://localhost:5173`.

## Docker

Tambien se puede servir como contenedor:

```bash
cd Frontend
docker compose up --build -d
```

El build recibe `VITE_BACKEND_URL` y `VITE_CA_URL` como build args y publica la SPA en `http://localhost:5173`.

## Estado respecto a la especificacion canonica

Ya alineado con `../docs/reference/voting-protocol.md`:
- el secreto `s` se genera localmente en el navegador;
- el `commitment` y el `nullifier` se derivan por eleccion usando `crypto-core`;
- el snapshot se descarga de forma publica y el `MerklePath` se reconstruye en local;
- el voto se cifra y se prueba localmente antes de salir del dispositivo;
- el secreto no se guarda en claro, sino cifrado con PIN;
- los artefactos criptograficos y el snapshot se verifican por hash antes de usarse.

Pendiente o incompleto:
- el relayer real sigue siendo una dependencia externa y no un flujo extremo a extremo cerrado desde este modulo;
- el recibo de registro de la CA no se exporta ni se reimporta todavia como evidencia portable de censura;
- la generacion ZK corre en el main thread y no en un Web Worker;
- no hay sincronizacion multi-dispositivo del secreto local.

## Archivos clave

- `src/router.tsx`
- `src/main.tsx`
- `src/use-cases/voter-register.ts`
- `src/use-cases/fetch-merkle-path.ts`
- `src/use-cases/cast-vote.ts`
- `src/lib/storage.ts`
- `src/lib/crypto/browser-runtime.ts`
- `src/lib/crypto/artifacts.ts`
- `src/clients/caClient.ts`
- `src/clients/electionsClient.ts`
- `src/clients/relayerClient.ts`
- `src/pages/admin/AdminElectionPage.tsx`
- `src/pages/voter/ElectionGatePage.tsx`
- `src/pages/voter/VerifyPage.tsx`

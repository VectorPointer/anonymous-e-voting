# Backend

## Fuente de verdad

El protocolo de voto de este repo lo fija `../docs/reference/voting-protocol.md`.
Este README describe lo que existe hoy en `Backend/`, como esta implementado y por que existe dentro de la arquitectura. Si algo contradice la especificacion, gana la especificacion.

## Que es este modulo

`Backend/` es la API principal de plataforma y el orquestador operativo entre portal, CA y artefactos criptograficos.

Su papel actual es:
- gestionar usuarios, sesiones y autenticacion ISEGO;
- crear y administrar elecciones;
- mantener roles `ADMIN`, `VOTER` y `AUDITOR`;
- servir dashboard y consultas de workspace;
- coordinar la carga y el freeze del censo con la CA;
- preparar y publicar los artefactos que consume el Frontend para votar.

Lo que no hace:
- no valida `user + code` del votante;
- no genera el secreto local `s`;
- no construye la prueba ZK en nombre del cliente;
- no ejecuta hoy el relayer ni el tally criptografico final.

## Distincion importante: `portalElectionId` vs `protocolElectionId`

Cada eleccion tiene dos identificadores con papeles distintos:
- `portalElectionId`: UUID interno del portal, usado en rutas, dashboard, roles y administracion.
- `protocolElectionId`: elemento de campo BN254 de 32 bytes generado por `generateCanonicalProtocolElectionId()`, usado por el protocolo criptografico.

El Frontend navega por `portalElectionId`, pero `crypto-core`, snapshots, Relayer y contrato trabajan con `protocolElectionId`.

## Que tiene hoy

- Una API Express con auth, dashboard, users y elecciones.
- PostgreSQL con Drizzle para `users`, `elections`, `user_election_roles` y `auth_sessions`.
- Un estado de eleccion simple: `SETUP -> REGISTRATION -> VOTING -> TALLYING -> CLOSED`.
- Orquestacion de carga de censo contra la CA mediante un JWT efimero de servicio.
- Construccion y publicacion de artefactos por eleccion: `crypto_core.js`, `crypto_core_bg.wasm`, `vote-keys.bundle` y `Verifier.sol`.
- Un `ElectionPublicBundle` firmado opcionalmente con hashes, URLs y `cryptoFingerprint` para el cliente.
- Freeze del censo que llama a la CA, recibe commitments y recomputa `merkleRoot` localmente con `crypto-core` para no depender de una raiz opaca.
- Publicacion de resultados sincronizados ya presentes en base de datos, pero sin tally criptografico real dentro de este modulo.

## Como esta organizado

- `src/app.ts` y `src/index.ts`: arranque HTTP, static de `/artifacts`, middlewares y bootstrap.
- `src/routes/*.ts` y `src/controllers/*.ts`: superficie HTTP agrupada por auth, elections, dashboard y users.
- `src/services/elections.service.ts`: orquestacion principal del ciclo de vida de una eleccion.
- `src/services/census.service.ts`: subida de CSV a la CA desde el contexto de un admin autenticado.
- `src/services/ca/ca-admin-client.service.ts`: cliente HTTP hacia la CA para carga y freeze del censo.
- `src/services/ca-upload-token.service.ts`: emision del token corto que autoriza a la CA a aceptar la operacion administrativa.
- `src/services/crypto/election-crypto.service.ts`: preparacion de artefactos ZK por eleccion.
- `src/services/crypto/crypto-build.service.ts`: cache, publicacion y hashes de artefactos usando `../Shared/crypto/node-build.js`.
- `src/services/elections/election-public.ts`: construccion del `ElectionPublicBundle` publico y firma opcional.
- `src/db/schema/*.ts`: modelo de datos de usuarios, elecciones, roles y sesiones.

## Flujos principales

### 1. Alta o edicion de una eleccion

1. `create(...)` o `update(...)` valida opciones, fechas y configuracion.
2. El backend genera `protocolElectionId` una sola vez en el alta.
3. La eleccion se guarda en `elections`.
4. Se deja `artifactsConfig` en estado `pending` y se lanza un build en background.

### 2. Subida del censo

1. Un admin autenticado llama a `POST /api/elections/:id/census`.
2. `census.service.ts` valida estado `SETUP`, tamano del CSV y acceso del admin.
3. El backend emite un token corto con `ca-upload-token.service.ts`.
4. `ca-admin-client.service.ts` llama a la CA con `csv`, `protocolElectionId` y `maxVoters`.
5. Si la CA acepta el fichero, el backend sincroniza `registeredVotersCount` y vuelve a comprobar artefactos.

### 3. Entrada en `REGISTRATION`

1. `POST /api/elections/:id/freeze` comprueba acceso admin.
2. `assertReadyForRegistration(...)` exige al menos un votante registrado y artefactos `ready`.
3. La eleccion pasa de `SETUP` a `REGISTRATION`.

Nota: el nombre historico `freeze` aqui no es el freeze canonico del censo; en este modulo solo abre el periodo de registro.

### 4. Freeze del censo y apertura de `VOTING`

1. `open(...)` intenta congelar el censo si la eleccion esta en `REGISTRATION` y aun no tiene `merkleRoot`.
2. `freezeCensus(...)` llama a la CA con `protocolElectionId`, profundidad Merkle y `portalElectionId`.
3. La CA devuelve `snapshotHash`, `commitmentCount` y `commitments` ordenados.
4. El backend recompone el Merkle tree localmente con el build Node de `crypto-core` y guarda `merkleRoot`, `snapshotHash` y `registeredVotersCount`.
5. `assertReadyForVoting(...)` exige artefactos listos, `registeredVotersCount > 0`, `merkleRoot` y `snapshotHash`.
6. Solo entonces la eleccion pasa a `VOTING`.

### 5. Publicacion del bundle publico

`GET /api/elections/:id/public-bundle` expone:
- `specVersion`, `portalElectionId` y `electionId` criptografico;
- estado y metadatos de la eleccion;
- `merkleRoot`, `snapshotHash` y `snapshotUrl` cuando existen;
- `tallyPublicKey` y hashes/URLs de `crypto-core` y `vote-keys.bundle`;
- `relayerUrl`, `bundleHash`, `cryptoFingerprint` y firma opcional del bundle.

## Superficie HTTP

### Auth y sesion

- `GET /health`
- `GET /api/auth/providers`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `GET /api/auth/me`

### Dashboard y usuarios

- `GET /api/dashboard/my-elections`
- `GET /api/users/search`

### Elecciones

- `POST /api/elections`
- `GET /api/elections/:id`
- `PATCH /api/elections/:id`
- `DELETE /api/elections/:id`
- `POST /api/elections/:id/freeze`
- `POST /api/elections/:id/freeze-census`
- `POST /api/elections/:id/open`
- `POST /api/elections/:id/close`
- `POST /api/elections/:id/import-tally-result`
- `GET /api/elections/:id/state`
- `GET /api/elections/:id/results`
- `GET /api/elections/:id/public-bundle`
- `POST /api/elections/:id/census`
- `POST /api/elections/:id/publish-results`

### Roles y seguimiento

- `POST /api/elections/:id/roles`
- `DELETE /api/elections/:id/roles/:userId/:role`
- `GET /api/elections/:id/admins`
- `GET /api/elections/:id/auditors`
- `GET /api/elections/:id/voters`
- `POST /api/elections/:id/link-vote`

## Datos y artefactos

Tablas principales:
- `users`: cuentas ISEGO.
- `elections`: metadatos, estado, resultados, `protocolElectionId`, `merkleRoot`, `snapshotHash` y `artifactsConfig`.
- `user_election_roles`: relacion usuario-eleccion-rol.
- `auth_sessions`: refresh tokens y rotacion de sesion.

Artefactos publicados por eleccion en `public-artifacts/` o `ARTIFACTS_DIR`:
- `/artifacts/elections/<portalElectionId>/crypto-core/crypto_core.js`
- `/artifacts/elections/<portalElectionId>/crypto-core/crypto_core_bg.wasm`
- `/artifacts/elections/<portalElectionId>/crypto-core/vote-keys.bundle`
- `/artifacts/elections/<portalElectionId>/crypto-core/Verifier.sol`

## Desarrollo

Variables importantes en `.env.example`:
- `DATABASE_URL`
- `PORT`
- `PUBLIC_BASE_URL`
- `ARTIFACTS_DIR`
- `CA_BASE_URL`
- `CA_PUBLIC_URL`
- `RELAYER_PUBLIC_URL`
- `JWT_SECRET`
- `JWT_REFRESH_SECRET`
- `CA_UPLOAD_JWT_SECRET`

Testing aislado local:
- `testing/example-user.example.json`: plantilla versionada del usuario de testing.
- `testing/example-user.local.json`: copia local creada por `npm run setup`; el backend la lee en `development` y crea o refresca ese usuario al arrancar.
- `npm run load:test-user`: carga ese usuario bajo demanda directamente contra la base.
- `./dev.sh load-test-user`: variante operativa que tambien se asegura de que la base este disponible y con el schema sincronizado.
- Si quieres evitar ese seeding automatico, arranca el backend con `SKIP_DEV_TEST_USER_BOOTSTRAP=true`.

Los artefactos ZK del backend reutilizan el runtime precompilado fijo de `Circuit-ZK/crypto-core/pkg/`; ya no se recompila Rust/WASM por eleccion ni por voto.

Comandos utiles:

```bash
./dev.sh run
./dev.sh start
./dev.sh stop
./dev.sh restart
./dev.sh status
./dev.sh logs
./dev.sh sync

npm run build
npm run check
npm run lint
npm run test
npm run db:sync
npm run db:reset
```

Por defecto la API escucha en `http://localhost:3000`.

## Estado respecto a la especificacion canonica

Ya alineado con `../docs/reference/voting-protocol.md`:
- existe un `protocolElectionId` canonico separado del UUID del portal;
- el Frontend consume un bundle publico con hashes y artefactos versionados;
- no se permite entrar en `VOTING` sin `merkleRoot` y `snapshotHash` guardados;
- la construccion del `merkleRoot` se puede recomputar localmente desde commitments anonimos;
- `specVersion` se arrastra desde `Shared/` y no se redefine por modulo.

Pendiente o incompleto:
- `merkleRoot` y `snapshotHash` ya forman parte del despliegue del contrato canonico, pero el Backend aun no los trata como invariante verificado extremo a extremo;
- las direcciones `verifierContract` y `electionContract` ya pueden exponerse por entorno, pero falta orquestacion automatica por eleccion;
- `relayerUrl` sigue siendo una integracion externa y no una canalizacion completa de voto aceptado;
- `publishResults(...)` no calcula el tally por si mismo; cierra la eleccion usando un resultado ya sincronizado previamente;
- este modulo no procesa ni verifica el `VotePacket` final;
- `link-vote` existe como API de participacion, pero no cierra todavia el flujo extremo a extremo con relayer y contrato.

## Archivos clave

- `src/app.ts`
- `src/routes/elections.routes.ts`
- `src/services/elections.service.ts`
- `src/services/census.service.ts`
- `src/services/ca/ca-admin-client.service.ts`
- `src/services/ca-upload-token.service.ts`
- `src/services/crypto/election-crypto.service.ts`
- `src/services/crypto/crypto-build.service.ts`
- `src/services/elections/election-public.ts`
- `src/db/schema/elections.ts`
- `src/db/schema/userElectionRoles.ts`

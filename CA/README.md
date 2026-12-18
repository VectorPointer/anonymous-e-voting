# CA

## Fuente de verdad

El protocolo de voto de este repo lo fija `../docs/reference/voting-protocol.md`.
Este README describe el estado actual del codigo de `CA/` y senala donde ya converge con la especificacion y donde aun hay deuda. Si algo contradice la especificacion, gana la especificacion.

## Que es este modulo

La `CA` es la autoridad operativa del censo privado antes del freeze.

Su papel actual es:
- recibir y validar el censo `user;code` de una eleccion;
- autenticar al votante con `user + code` sin pasar por las cuentas ISEGO;
- registrar un `commitment` por eleccion sin conocer el secreto local `s`;
- congelar y publicar un snapshot anonimo de commitments;
- servir ese snapshot como artefacto publico para que el cliente reconstruya el `MerklePath` localmente.

Lo que no hace:
- no gestiona usuarios, sesiones ni roles de plataforma;
- no define la criptografia del protocolo;
- no genera el secreto del votante;
- no calcula el `MerklePath` para cada usuario;
- no envia votos al relayer ni a blockchain.

## Que tiene hoy

- Una API Express en `src/app.ts` con rutas administrativas y de votante.
- Una base de datos PostgreSQL propia inicializada desde `src/db/bootstrap.ts`.
- Tres tablas: `election_voter_credentials`, `commitments` y `election_definitions`.
- Un parser CSV estricto en `src/services/credential-csv.service.ts` que acepta solo `user;code`, sin cabecera, y rechaza el fichero completo si una sola fila falla.
- Reemplazo completo del censo por eleccion, pero sin permitir borrar o cambiar el codigo de credenciales que ya han sido usadas para registrar un commitment.
- Tokens JWT de vida corta para separar "credencial valida" de "registro de commitment".
- Recibos de registro con `electionId`, `commitment`, `acceptedAt` y `signature`.
- Freeze del censo que genera `frozen-census.snapshot.json`, lo serializa de forma canonica y devuelve `snapshotHash`.

## Como esta organizado

- `src/app.ts` y `src/server.ts`: arranque HTTP, middlewares, `health` y publicacion de `/artifacts`.
- `src/controllers/admin-census.controller.ts`: carga de censo y freeze administrativo.
- `src/controllers/registration.controller.ts`: endpoints publicos de acceso a registro y alta de commitment.
- `src/services/registration.service.ts`: emision y verificacion de tokens de registro, firma opcional de recibos y validacion de formato del commitment.
- `src/services/census-freeze.service.ts`: construccion del snapshot canonico y escritura del artefacto congelado.
- `src/services/platform-election.service.ts`: consulta al Backend para comprobar que la eleccion esta realmente en `REGISTRATION`.
- `src/repositories/election-census.repository.ts`: reglas de persistencia del censo, bloqueo de credenciales usadas y listado ordenado de commitments.
- `../Shared/crypto/protocol.js`, `../Shared/crypto/canonical-json.js` y `../Shared/crypto/hex.js`: utilidades compartidas que fijan `specVersion`, snapshot, serializacion y normalizacion hex.

## Flujos principales

### 1. Carga administrativa del censo

1. El Backend emite un token efimero de subida para una eleccion.
2. `POST /api/admin/elections/:portalElectionId/census` recibe `csv`, `protocolElectionId` y `maxVoters`.
3. La CA guarda o actualiza la pareja `portalElectionId -> protocolElectionId` en `election_definitions`.
4. El CSV se parsea y valida linea a linea.
5. `replaceForElection(...)` reemplaza las credenciales no usadas y conserva las ya usadas si siguen presentes con el mismo codigo.

### 2. Registro del votante

1. `POST /api/elections/:portalElectionId/registration-access` recibe `user` y `code`.
2. La CA pide al Backend el estado actual de la eleccion y solo continua si esta en `REGISTRATION`.
3. Si `user + code` es valido y esa credencial aun no esta usada, devuelve `registrationToken`.
4. El Frontend genera localmente `s` y calcula el `commitment` con `crypto-core`.
5. `POST /api/elections/:portalElectionId/register` registra el commitment y marca la credencial como usada.
6. La respuesta incluye un recibo; si existe `CA_SIGNING_PRIVATE_KEY`, la firma se hace sobre `stableStringify(...)`.

### 3. Freeze del censo

1. `POST /api/admin/elections/:portalElectionId/freeze-census` recibe `protocolElectionId` y `merkleTreeDepth`.
2. La CA carga todos los commitments de la eleccion ordenados lexicograficamente.
3. `buildFrozenCensusSnapshot(...)` construye el snapshot con `specVersion`, `portalElectionId`, `protocolElectionId`, profundidad y lista de commitments.
4. `stableStringify(...)` fija la representacion binaria y `sha256Hex(...)` calcula `snapshotHash`.
5. El snapshot se escribe en `/artifacts/elections/<portalElectionId>/census/frozen-census.snapshot.json`.

## Interfaces HTTP

- `GET /health`: comprueba servicio y base de datos.
- `POST /api/admin/elections/:portalElectionId/census`: reemplaza el censo de una eleccion.
- `POST /api/admin/elections/:portalElectionId/freeze-census`: publica el snapshot anonimo congelado.
- `POST /api/elections/:portalElectionId/registration-access`: valida `user + code` y devuelve token corto de registro.
- `POST /api/elections/:portalElectionId/register`: registra un `commitment` usando el token anterior.
- `GET /artifacts/...`: sirve snapshots congelados y otros artefactos estaticos del modulo.

## Datos y decisiones de implementacion

- `user_id` se normaliza a minusculas antes de persistirse.
- `code_hash` usa `bcrypt` y nunca se almacena en claro.
- `used_at` es la frontera operativa que impide reutilizar la misma credencial para otro commitment.
- `commitment` debe ser un hex canonico de 32 bytes.
- La tabla `commitments` impone unicidad por `(portal_election_id, commitment)`.
- El route param `:portalElectionId` es el id de portal; el recibo usa el `protocolElectionId` guardado en `election_definitions`.
- El snapshot contiene solo commitments anonimos; no contiene identidades reales.

## Desarrollo

Entorno principal en `.env.example`:
- `DATABASE_URL`
- `PORT`
- `ISEGO_BACKEND_URL`
- `JWT_SECRET`
- `REGISTRATION_TOKEN_EXPIRES_IN`
- `CA_UPLOAD_JWT_SECRET`
- `CA_SIGNING_PRIVATE_KEY`

Comandos utiles:

```bash
./dev.sh run
./dev.sh start
./dev.sh stop
./dev.sh restart
./dev.sh status
./dev.sh logs
./dev.sh check

npm run build
npm run start
```

Por defecto el servicio escucha en `http://localhost:4000`.

## Estado respecto a la especificacion canonica

Ya alineado con `../docs/reference/voting-protocol.md`:
- la CA no conoce `s`;
- el `commitment` se trata como valor opaco y el secreto se genera fuera de este modulo;
- el freeze publica un snapshot anonimo y ordenado que permite calcular el path en local;
- la CA no expone una API canonica de `getMerklePath(commitment)`;
- se detecta doble registro por credencial usada y commitment duplicado.

Pendiente o incompleto:
- la firma del recibo de registro es opcional en runtime; la especificacion la quiere obligatoria;
- no se publica `snapshotSignature`;
- este modulo no ancla `merkleRoot` ni `snapshotHash` on-chain;
- no hay un log auditable de recibos para demostrar exclusiones antes del freeze;
- no hay suite de tests automatizados propia.

## Archivos clave

- `src/app.ts`
- `src/controllers/admin-census.controller.ts`
- `src/controllers/registration.controller.ts`
- `src/services/registration.service.ts`
- `src/services/census-freeze.service.ts`
- `src/services/platform-election.service.ts`
- `src/repositories/election-census.repository.ts`
- `src/db/bootstrap.ts`
- `../Shared/crypto/protocol.js`

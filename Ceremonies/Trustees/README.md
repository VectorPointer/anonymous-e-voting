# Trustees — Distributed Key Generation (DKG) & Threshold Decryption

Genera la `tallyPublicKey` de una eleccion mediante una ceremonia DKG entre trustees independientes.
Despues, permite el desbloqueo de resultados mediante threshold decryption (tally).

## Producto

El modelo objetivo del producto es:
- `empresa`
- `auditoria`
- `isego`

Cada trustee ocupa un slot fijo y el relay acepta ese slot solo desde la IP configurada para ese trustee.

## Tally (Threshold Decryption)

Despues de una eleccion, los trustees participan en una segunda ceremonia para descifrar los resultados.

### Flujo

```
1. SETUP
   - Cada trustee tiene localSecretShare de la ceremonia DKG
   - El relay publica los aggregated ciphertexts (puntos de curva)

2. PARTIAL DECRYPTION
   - Cada trustee computes: partialDecryption = secretShare × R
   - Genera ZKP Schnorr proof de correctitud
   - Envia ambos al relay

3. VERIFICATION  
   - Relay verifica cada proof contra electionId + trusteeId
   - Recolecta hasta alcanzar threshold (t)

4. COMBINE
   - Coefficients de Lagrange para trustees participantes
   - Combina partial decryptions: tally = Σ (partialDecryption_i × λ_i)
   - Extrae counts de voto via discrete log (BSGS)
```

### Comandos

```bash
# Simular threshold decryption (solo crypto, sin red)
node --import tsx scripts/tally-simulation.ts

# Tests de tally (requiere vitest)
npx vitest run test/tally-ceremony.test.ts
```

### Estado (TallyRound)

- `WAITING` → aguarda ciphertexts agregado del relay
- `PARTIAL_DECRYPTION` → computes partial decryption + proof  
- `VERIFICATION` → receives y verifica peer decryptions
- `COMPLETE` → finalize cuando threshold alcanzado

### Artefactos Tally

- `partialDecryption`: 64 bytes (punto de curva)
- `shareProof`: 128 bytes (ZKP Schnorr)
- `tallyResult`: electionId, votes, threshold, resultHash

## Seguridad actual

- El relay ya no usa una allowlist solo por `senderId`
- Cada trustee se autentica por IP de origen y queda ligado a un unico socket
- El relay rechaza cualquier mensaje posterior cuyo `senderId` no coincida con el socket que hizo `JOIN_SESSION`
- `CEREMONY_COMPLETE` solo lo emite el relay cuando todos los trustees han enviado un `SHARE_ACK` valido
- El relay persiste transcript y estado para auditoria
- Cada trustee persiste checkpoints y artefactos locales para no perder material si cae el contenedor

Importante:
- Esta version sigue pensada para red privada entre trustees
- El relay no debe exponerse publicamente sin una capa de autenticacion/identidad mas fuerte que IP

## Artefactos

### Public Artifact

Se importa en el backend y contiene:
- `tallyPublicKey`
- `threshold`
- `trusteeCount`
- `trustees`
- `commitments`
- `transcriptHash`
- `artifactHash`

### Local Secret Artifact

Se queda en cada trustee y contiene:
- `localSecretShare`
- `operationalPublicKey`

### Trustee Checkpoint

Se guarda localmente durante la ceremonia y contiene:
- keypair operacional
- polinomio local
- commitments recibidos
- shares verificados
- estado del ACK

### Relay Audit Files

El relay guarda:
- snapshot del estado de la sesion
- transcript persistido con hash canónico

## Desarrollo local

`./dev.sh` levanta relay y trustees en local usando IPs loopback distintas por trustee (`127.0.0.11`, `127.0.0.12`, `127.0.0.13`) para que la autenticacion por IP se pruebe de verdad.

```bash
./setup.sh
./dev.sh
npm run check
npm test

# Simular threshold decryption
node --import tsx scripts/tally-simulation.ts
```

Si ademas quieres que el artefacto publico se envie al backend automaticamente al terminar la ceremonia:

```bash
BACKEND_BASE_URL=http://localhost:3000 \
DKG_IMPORT_API_KEY=<la-misma-del-backend> \
./dev.sh
```

En localhost la forma mas simple es usar el wrapper:

```bash
../DevOps/Ceremonies/localhost-dkg.sh --election-id <ELECTION_UUID>
```

Notas:
- corre todos los roles en este host: ISEGO (relay + trustee `isego`) y los trustees externos
- el wrapper invoca los mismos scripts que un despliegue real (`isego/start-dkg.sh`, `external/join-dkg.sh`)
- solo el trustee `isego` importa el artefacto al backend
- lee `DKG_IMPORT_API_KEY` directamente de `../Backend/.env`

Para operacion sobre internet, ver `DevOps/Ceremonies/README.md`.

## Docker

El `docker-compose.yml` ya no es la fuente manual de verdad. Se genera con `scripts/render-compose.mjs` a partir de `TRUSTEE_IDS`, `TRUSTEE_IPS`, `THRESHOLD`, etc.

Render por defecto:

```bash
npm run docker:start
```

Render para otra topologia:

```bash
TRUSTEE_IDS=empresa,auditoria,isego,backup \
TRUSTEE_IPS=172.28.0.21,172.28.0.22,172.28.0.23,172.28.0.24 \
THRESHOLD=3 \
npm run docker:render
```

Detalles operativos:
- el relay se publica solo en `127.0.0.1:${RELAY_PORT}`
- cada trustee tiene IP fija en la red Docker
- el healthcheck del relay es TCP real, no HTTP falso sobre un WebSocket puro
- los datos persisten en volumenes separados por trustee y relay
- si configuras `BACKEND_BASE_URL`, el trustee designado importara automaticamente el artefacto publico al backend al finalizar

Comandos utiles:

```bash
npm run docker:build
npm run docker:start
npm run docker:logs
npm run docker:stop
```

## Variables principales

| Variable | Uso |
|---|---|
| `TRUSTEE_IDS` | Lista ordenada de trustees |
| `TRUSTEE_IPS` | Lista ordenada de IPs permitidas para cada trustee |
| `TRUSTEE_SOURCE_IP` | IP de salida que usa el trustee al conectarse al relay |
| `THRESHOLD` | Umbral de la ceremonia |
| `CEREMONY_ID` | Identificador unico de ceremonia |
| `ELECTION_ID` | UUID de la eleccion objetivo |
| `DATA_DIR` | Directorio persistente local |
| `BACKEND_BASE_URL` | URL base del backend, sin `/api`, por ejemplo `http://localhost:3000` |
| `DKG_IMPORT_API_KEY` | API key estatica que protege `import-dkg-artifact` |
| `BACKEND_IMPORT_TRUSTEE_ID` | Trustee autorizado a hacer el import automatico |

## Importacion en backend

Importa el artefacto publico completo del trustee en `POST /api/elections/:id/import-dkg-artifact`.

Ahora hay dos modos:
- manual, usando el JSON persistido en `data/<trustee>/artifacts/...`
- automatico, si `BACKEND_BASE_URL` y `DKG_IMPORT_API_KEY` estan configurados

El backend ahora:
- valida el `artifactHash`
- exige que `artifact.electionId === :id`
- guarda `trustees`, `commitments`, `transcriptHash` y metadatos completos
- no sobreescribe el resto de `trusteesConfig`
- fuerza rebuild criptografico si la `tallyPublicKey` importada no coincide con la lista para esa eleccion

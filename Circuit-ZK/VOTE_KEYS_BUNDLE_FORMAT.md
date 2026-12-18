# `vote-keys.bundle`

## Estado

Este documento define el formato binario real que usa hoy el repo para `vote-keys.bundle`.

No es un estandar externo. Es un contrato tecnico interno entre:

- `crypto-core`
- Backend
- Frontend
- Relayer
- tooling de despliegue

## Para que sirve

`vote-keys.bundle` es el artefacto publico que agrupa el material criptografico necesario para una eleccion.

Hoy se usa para:

- construir `ElectionPackage` en el Frontend;
- generar y verificar votos con `crypto-core`;
- verificar off-chain en el relayer con `Vote.verifyBundle(...)`;
- generar el `Verifier.sol` compatible con esa misma eleccion.

## Layout binario actual

Orden exacto de bytes:

```text
[candidate_count:1]
[tally_pk_x:32]
[tally_pk_y:32]
[pk_len_le_u32:4]
[pk_bytes:pk_len]
[vk_bytes:resto_del_buffer]
```

## Campos

### `candidate_count`

- 1 byte sin signo.
- Debe coincidir con `NUM_CANDIDATES` del binario `crypto-core` que lo consume.

Consecuencia:

- si el bundle se generó para un numero de candidatos distinto al del runtime que lo lee, el parseo falla.

### `tally_pk_x` y `tally_pk_y`

- 32 bytes cada uno.
- Forman la clave publica de tally sobre Baby JubJub.
- Juntos ocupan 64 bytes.

Semantica:

- esta es la clave publica que usa el cifrado ElGamal del voto;
- el bundle queda ligado a esa clave publica.

### `pk_len_le_u32`

- entero `u32` little-endian.
- indica la longitud exacta de `pk_bytes`.

### `pk_bytes`

- proving key Groth16 serializada.
- su longitud viene dada por `pk_len_le_u32`.

Uso actual:

- `Vote.prove(...)` la usa para construir la prueba.

### `vk_bytes`

- verifying key Groth16 serializada.
- ocupa el resto del buffer despues de `pk_bytes`.

Uso actual:

- `Vote.verifyBundle(...)` la usa para verificar la prueba;
- `Contract.generateVerifier(voteKeysBundle)` la transforma en `Verifier.sol`.

## Invariantes importantes

### 1. Bundle y verifier nacen juntos

`vote-keys.bundle` y `Verifier.sol` deben salir del mismo setup criptografico.

No es correcto:

- mezclar un bundle de una eleccion con el verifier de otra;
- regenerar uno sin regenerar el otro.

### 2. El bundle esta ligado al build del circuito

El formato actual depende de constantes de compilacion como:

- `NUM_CANDIDATES`
- `MERKLE_TREE_DEPTH`
- `VOTES_PER_VOTER`

Consecuencia:

- si cambian esos parametros, hay que regenerar `vote-keys.bundle`, `Verifier.sol` y el runtime que los consume.

### 3. El parser actual valida poco a poco

Hoy existen dos niveles de validacion:

- validacion completa dentro de `crypto-core`, que parsea todo el layout;
- validacion ligera en `Shared/crypto/zk-artifacts.js`, que hoy solo inspecciona el byte inicial de `candidate_count` y la coherencia externa con `Verifier.sol`.

Esto significa que la especificacion de este fichero ya existe en el runtime Rust aunque antes no estuviera escrita en un documento propio.

## Generacion actual

El bundle se genera hoy con:

```ts
cryptoCore.VoteSetup.create(tallyPublicKey)
```

En el Backend:

- se publica como `vote-keys.bundle`;
- se publica tambien el `Verifier.sol` derivado del mismo bundle.

## Consumo actual

### Frontend

- descarga `vote-keys.bundle` desde el bundle publico de la eleccion;
- construye con el `ElectionPackage`;
- genera y verifica el `VotePacket` localmente.

### Relayer

- carga `vote-keys.bundle` de la eleccion resuelta;
- usa `Vote.verifyBundle(...)` para verificar antes de gastar gas.

### Tooling de despliegue

- puede usar el bundle para validar coherencia entre artefactos y contrato.

## Compatibilidad

Este formato debe tratarse como `canonical interno` del repo mientras no se defina una version nueva.

Si en el futuro cambia el layout, deberia hacerse al menos esto:

1. versionar la especificacion;
2. actualizar generadores y parsers juntos;
3. evitar compatibilidad silenciosa entre formatos.

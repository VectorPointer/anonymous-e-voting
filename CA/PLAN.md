# CA Plan

## Objetivo actual

Mantener la CA como modulo de censo y registro, no como modulo de criptografia de voto.

## Fronteras del modulo

- valida `user + code` contra el censo privado
- emite tokens efimeros de registro
- almacena commitments normalizados por eleccion
- reparte Merkle paths y snapshot cuando esa parte quede conectada
- no define formulas criptograficas propias de voto

## Fuente de verdad criptografica

- `Circuit-ZK/crypto-core` define commitment electoral, nullifier, `ElectionPackage` y `VotePacket`
- la CA solo valida formato y persistencia mientras no exista una validacion Node integrada con `crypto-core`

## Criterios de implementacion profesional

- configuracion fail-fast para secretos obligatorios
- validacion explicita de formatos de entrada
- responsabilidades separadas por servicio
- tokens efimeros con expiracion alineada a configuracion
- nada de defaults inseguros en produccion

## Siguientes pasos razonables

1. exponer endpoint real de `MerklePathBundle` firmado
2. integrar validacion/normalizacion de artefactos de freeze (`merkleRoot`, `snapshotHash`)
3. añadir tests de servicios para registro, conflictos de censo y commitments duplicados

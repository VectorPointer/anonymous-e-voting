# P10-TALLY-CRYPTO — Descifrado umbral verificable y pruebas Chaum-Pedersen

| Campo | Valor |
|---|---|
| Tipo | Criptografía / protocolo |
| Alcance | Trustees, Backend, Frontend (verificador), contrato `TallyAnchor` |
| Estado | Final |
| Prioridad | P0 antes de la primera elección con valor real |

## Objetivo

Garantizar que el resultado publicado del recuento es exactamente el descifrado
del agregado de votos cifrados, sin que ningún trustee individual ni ISEGO pueda
manipular el resultado o aprender votos individuales.

## Modelo

- Esquema ElGamal aditivo sobre BabyJubJub.
- Clave pública agregada `tally_pk = Σ tally_pk_i` producida por el DKG (P09).
- Umbral `t-of-n`: cualquier `t` trustees pueden cooperar para descifrar; menos
  de `t` no aprenden nada.
- Cada trustee aporta un **descifrado parcial** del tally agregado y una prueba
  Chaum-Pedersen de que dicho descifrado parcial es consistente con su clave
  pública parcial.

## Diseño

### Agregación on-chain

- El contrato `BallotBox` mantiene `aggregateCipher = Σ voteCipher_i` actualizado
  con cada voto válido.
- Al cerrar votación, `aggregateCipher` queda fijo y se ancla con firma EIP-712
  (P11).

### Descifrado parcial por trustee

Cada trustee `i` que participa publica:

```
partial_i = (C1)^{s_i}
```

donde `C1` es el primer componente del cifrado agregado y `s_i` es su share del
secreto del DKG.

### Prueba Chaum-Pedersen

Cada trustee adjunta una prueba de igualdad de logaritmos discretos (DLEQ) que
demuestra:

```
log_G(tally_pk_i) == log_{C1}(partial_i)
```

Esto garantiza que el descifrado parcial usa **la misma** clave secreta cuya
clave pública se publicó en el DKG. Sin esta prueba un trustee podría sabotear el
resultado con un share inventado.

Formato (no interactivo, Fiat-Shamir):

```ts
interface PartialDecryptionProof {
  trusteeIndex: number;
  partial: BabyJubPoint;       // (C1)^{s_i}
  commitmentA: BabyJubPoint;   // r·G
  commitmentB: BabyJubPoint;   // r·C1
  challenge: bigint;           // hash(tally_pk_i, partial, A, B, protocolElectionId)
  response: bigint;            // r + challenge·s_i  (mod l)
  kid: string;                 // kid del trustee
  signature: Ed25519Signature; // sobre el blob anterior
}
```

### Combinación

- El agregador (ISEGO o cualquier observador) combina `≥ t` descifrados parciales
  con coeficientes Lagrange:

```
M = (C1)^{s} = Π partial_i^{λ_i}
```

- El plaintext aditivo es `T = C2 / M`, y dado `T = G^{result}`, se recupera
  `result` por discrete log en rango pequeño (suma de votos en `{0, ..., N}` cabe
  en tabla precomputada).

### Verificación pública

Cualquier observador (auditor externo, votante curioso) puede:

1. Descargar `aggregateCipher`, `tally_pk_i` para todos los trustees, y los
   `PartialDecryptionProof` publicados.
2. Verificar cada Chaum-Pedersen.
3. Recombinar y verificar que `T = G^{result}` con el `result` publicado.

Toda la información necesaria para esa verificación está en el bundle público
firmado (P12).

## Anclaje on-chain

Contrato `TallyAnchor` por elección:

- `setAggregate(protocolElectionId, aggregateCipher)` — al cierre, EIP-712.
- `submitPartial(protocolElectionId, trusteeIndex, partial, proof)` — verifica la
  Chaum-Pedersen on-chain (BabyJubJub está disponible vía precompiled o lib
  estándar; coste evaluado en P09).
- `finalize(protocolElectionId, result, lagrangeIndices)` — emite `Tallied`.

Si la verificación on-chain de Chaum-Pedersen es inviable por gas, se hace
off-chain con verificación firmada por auditor + bundle público; el on-chain
guarda solo el hash del bundle final.

## Tolerancia a fallos

- Con `t-of-n`, hasta `n - t` trustees pueden estar offline o ser maliciosos.
- Si un trustee envía un parcial inválido (Chaum-Pedersen falla), se ignora; si
  más de `n - t` fallan, la elección se bloquea y se ejecuta el runbook de
  recuperación (P07).

## Frontend / verificador

- Frontend incluye un verificador independiente del backend que recompone el
  resultado a partir del bundle público.
- Auditor externo puede ejecutar `pti audit verify-tally <bundle>` desde el kit
  P17.

## Estado final esperado

- Cada trustee produce descifrado parcial + Chaum-Pedersen firmado con su `kid`.
- Verificador on-chain o off-chain de la prueba publicado y testeado.
- Bundle público contiene todo lo necesario para reverificación independiente.
- Tests E2E:
  - Trustee enviando partial inválido es rechazado.
  - `t` trustees cooperando reproducen el resultado correcto.
  - `t-1` trustees no pueden descifrar (test estructural).
- Documento `docs/tally-protocol.md` con el detalle criptográfico.

## Riesgos

- **Coste de gas en verificación on-chain**: alternativa off-chain con anclaje
  por hash; decisión documentada según resultados de benchmark.
- **Trustee con clave perdida tras DKG**: si baja del umbral viable, no se puede
  finalizar. Mitigación: re-DKG si se detecta antes de votación; aborto controlado
  si se detecta después.
- **Tabla discrete log demasiado grande**: limitar votantes por elección o
  particionar tally por candidato.

## Fuera de alcance

- DKG y trusted setup MPC: `P09-ZK-CIRCUIT-MPC`.
- Anclaje firmado del snapshot del censo: `P11-SNAPSHOT-ANCHOR`.
- Firmado del bundle final que recoge todo esto: `P12-SIGNED-ARTIFACT-CHAIN`.

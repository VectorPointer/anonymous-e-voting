# P09-ZK-CIRCUIT-MPC — Hardening del circuito y ceremonia MPC del trusted setup

| Campo | Valor |
|---|---|
| Tipo | Criptografía / protocolo / ceremonia |
| Alcance | Circuit-ZK, Trustees, Frontend (verificación), contrato `BallotVerifier` |
| Estado | Final |
| Prioridad | P0 antes de cualquier elección con valor real |

## Objetivo

El circuito Groth16 que prueba la validez de un voto debe vincular criptográficamente
el voto al `tally_pk` (clave pública agregada del DKG) y debe estar instanciado con
parámetros producidos por una ceremonia MPC multipartita verificable, de modo que ni
ISEGO ni un trustee individual conozcan el toxic waste.

## Problemas a cerrar

1. `tally_pk` viaja como input público sin estar atado al circuito → un atacante
   podría sustituirlo por una clave que él controle.
2. Setup de Groth16 generado por una sola parte (toxic waste no neutralizado) →
   ese actor puede forjar pruebas válidas.
3. `Trustees/` actual contiene mezcla de responsabilidades (DKG, descifrado,
   ceremonia) sin separación clara.

## Diseño

### Inputs públicos del circuito

- `merkleRoot` (bytes32): raíz del censo congelado (P11).
- `nullifierHash` (BN254): para anti-doble-voto.
- `voteCipher` (encoding compacto del cifrado ElGamal sobre BabyJubJub).
- `tallyPkX`, `tallyPkY`: coordenadas del `tally_pk` agregado del DKG.
- `protocolElectionId` (bytes32): atadura a la elección.

### Atadura `tally_pk` ↔ voto

- El circuito prueba que `voteCipher` es un cifrado ElGamal **bajo `tally_pk`** del
  voto en claro `v` con randomness `r`. La clave entra en las restricciones, no
  como acompañamiento.
- El contrato `BallotVerifier` recibe `tally_pk` como input público y rechaza si no
  coincide con el `tally_pk` registrado on-chain para ese `protocolElectionId`.
- `tally_pk` se publica on-chain en `setTallyKey(protocolElectionId, tallyPk)` con
  firma EIP-712 del agregador y `kid` (P12).

### Hardening adicional del circuito

- Validación de pertenencia: `commitment` ∈ árbol Merkle con `merkleRoot` raíz.
- Validación de rango del voto: `v ∈ {0, 1}` para binarios; `v ∈ {0, ..., k}` para
  múltiples candidatos con descomposición unaria probada.
- Nullifier = MiMC(`voterSecret`, `protocolElectionId`); ataduración explícita a la
  elección para evitar reuse cross-election.
- Sin "señal de descarte": cada wire tiene una restricción que la usa.

## Ceremonia MPC

### Modelo

- Ceremonia multi-party trusted setup en dos fases (Powers of Tau + Phase 2
  específica del circuito).
- Mínimo **5 contribuyentes independientes** con representación diversa:
  ISEGO, cliente, auditor externo, trustee externo, miembro académico/comunidad.
- La ceremonia se considera segura mientras al menos **uno** de los participantes
  sea honesto y borre su entropía.

### Protocolo

1. **Phase 1** (Powers of Tau, reusable):
   - Se reutiliza una ceremonia pública existente confiable (e.g. perpetual
     powers of tau) hasta `2^k` constraints suficientes para el circuito.
   - Hash de la transcript final se ancla en `docs/ceremony/phase1.txt`.

2. **Phase 2** (específica del circuito):
   - Cada participante recibe el `last.zkey`, contribuye con entropía local,
     genera `next.zkey` y la hace pública.
   - Uso de `snarkjs zkey contribute` o equivalente, con beacon final público
     (e.g. hash de un bloque de Bitcoin posterior a la última contribución).
   - Cada `nextN.zkey` se firma por su contribuyente y se publica con su hash.

3. **Verificación**:
   - `snarkjs zkey verify` sobre la cadena.
   - Reproducibilidad: el `verifier.sol` derivado del `final.zkey` se hashea y se
     ancla en repo y on-chain.

### Artefactos finales

- `Circuit-ZK/build/ballot.r1cs`
- `Circuit-ZK/build/ballot.wasm`
- `Circuit-ZK/build/ballot.final.zkey`
- `Circuit-ZK/build/ballot.vkey.json`
- `Circuit-ZK/build/BallotVerifier.sol`
- `docs/ceremony/manifest.json`: lista ordenada de contribuciones con hashes,
  firmas, fechas, beacon. Firmado por ISEGO con `kid` de bundle (P12).

### Operación de la ceremonia

- Runbook `DevOps/Ceremonies/README.md` y scripts en `DevOps/Ceremonies/`:
  - `isego/`: orquesta la ceremonia.
  - `external/`: kit firmado para contribuyente externo (P17).
- Auditor externo verifica la cadena al cierre y firma un attestation.

## Refactor de `Trustees/`

`Trustees/` se reordena para que cada subcarpeta tenga un único propósito:

```
Trustees/
  dkg/         # ceremonia DKG por elección, deriva tally_pk
  decrypt/     # descifrado parcial + Chaum-Pedersen (P10)
  mpc-setup/   # contribución a ceremonia MPC del circuito
  data/        # estado persistente local del trustee (cifrado)
  cli/         # entrada `pti trustee ...`
  shared/      # tipos comunes
```

- Cada subdominio expone una interfaz tipada en `Trustees/shared/`.
- `data/` está cifrado en reposo con clave del operador del trustee.
- Backups del trustee: responsabilidad del operador, plantilla en P17.

## Verificación on-chain

- `BallotVerifier.sol` generado por la ceremonia se despliega como parte del
  bundle de elección.
- `ElectionAnchor.sol` o equivalente guarda:
  - `protocolElectionId`
  - `merkleRoot`
  - `tallyPk` (firmado, P12)
  - `verifierAddress` o hash de `verifier.vkey`
- Cualquier verificador externo puede reproducir la verificación con solo el
  bundle público.

## Estado final esperado

- Circuito vincula `tally_pk` por construcción; tests adversariales lo prueban.
- `final.zkey` producido por ceremonia MPC con ≥ 5 partes diversas y manifest
  firmado.
- `BallotVerifier.sol` desplegado y referenciado por `protocolElectionId` on-chain.
- `Trustees/` reorganizado con responsabilidades disjuntas.
- Documento `docs/zk-protocol.md` describe inputs públicos, restricciones,
  amenazas cubiertas.
- Test E2E genera prueba con `tally_pk` correcto y rechaza con `tally_pk`
  alternativo.

## Riesgos

- **Toxic waste si todos los participantes coluden**: mitigado con diversidad de
  partes y beacon público; el coste de coludir es organizativamente alto.
- **Pérdida de un `nextN.zkey`**: la cadena se rompe y exige rehacer Phase 2.
  Política: cada contribuyente publica antes de borrar su entropía local.
- **Cambio del circuito tras la ceremonia**: invalida el setup. Política: cualquier
  cambio del circuito exige nueva Phase 2.

## Fuera de alcance

- Pruebas de correctness de descifrado parcial: `P10-TALLY-CRYPTO`.
- Anclaje on-chain del snapshot completo: `P11-SNAPSHOT-ANCHOR`.
- Firmado del bundle del verificador y artefactos: `P12-SIGNED-ARTIFACT-CHAIN`.

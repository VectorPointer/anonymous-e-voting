# Circuit-ZK - Pendiente

## Estado actual

`crypto-core` cubre Groth16 sobre BN254, BabyJubJub, MiMC-5, Merkle sparse,
Shamir, exports WASM y `VotingContract.sol` con verificación on-chain.

## Pendiente

### 1. Atadura `tally_pk` ↔ voto en el circuito
Hoy `tally_pk` es input público acompañante; un atacante podría sustituirlo
por una clave que él controle. Debe entrar en las restricciones del
circuito (probar que `voteCipher` es ElGamal bajo `tally_pk`) y `BallotBox`
debe verificar que `tally_pk` coincide con el `setTallyKey` firmado on-chain.
Cubierto por `P09-ZK-CIRCUIT-MPC`.

### 2. Ceremonia MPC multipartita del trusted setup
El `final.zkey` actual proviene de una ceremonia limitada. Phase 2 con ≥ 5
contribuyentes diversos, beacon público, manifest firmado y reproducible.
Cubierto por `P09-ZK-CIRCUIT-MPC`.

### 3. Prueba Chaum-Pedersen del descifrado parcial
Cada trustee debe acompañar su `partial decryption` con DLEQ
(`log_G(tally_pk_i) == log_{C1}(partial_i)`). Sin ella un trustee puede
sabotear el resultado. Cubierto por `P10-TALLY-CRYPTO`.

### 4. Optimización de gas con precompiles BN254
`VotingContract.sol` usa operaciones de punto en Solidity puro. EIP-196/197
reduciría coste. Decisión depende del benchmark de gas en `P14-PREMIUM-NETWORK`.

### 5. Benchmarks E2E
Falta benchmark con 1000+ votantes simulados midiendo proving time, gas y
tally combinado. Gate de release según `P15-RELEASE-SUPPLY-CHAIN`.

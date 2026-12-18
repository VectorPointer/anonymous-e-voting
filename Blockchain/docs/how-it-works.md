# Blockchain Module

`Blockchain/` concentra dos responsabilidades:

- la superficie on-chain del proyecto;
- la consola de auditoria para revisar nodo, transacciones, eventos y estado del contrato.

## Contratos

La fuente de verdad de contratos es `Blockchain/contracts/`.

- `VotingContract.sol` es el contrato canonico del flujo `Frontend -> Relayer -> Blockchain`.
- `BJJ.sol` mantiene las operaciones de Baby JubJub que el contrato necesita para acumular ciphertexts y combinar shares.
- `IGroth16Verifier.sol` define la interfaz minima del verifier Groth16.
- `MockGroth16Verifier.sol` solo existe para tests y despliegues de prueba.

## Consola de auditoria

La consola web ya no usa Python.

- esta hecha con React + Vite;
- se sirve por Docker con Nginx, igual que `Frontend/`;
- consulta Besu a traves del proxy `/rpc`;
- inspecciona bloques, mempool, eventos y estado del `VotingContract`.

## Relacion con Circuit-ZK

`Circuit-ZK/` sigue siendo el modulo criptografico:

- genera el verifier Solidity;
- mantiene `crypto-core`;
- ejecuta tests y despliegues Hardhat apuntando a `Blockchain/contracts`.

Asi se evita mezclar el codigo on-chain con el codigo criptografico sin volver a abrir una segunda arquitectura de contratos paralela.

# Modulo Blockchain

`Blockchain/` vuelve a ser el modulo dueno de todo lo on-chain del proyecto.

## Que vive aqui

- `contracts/`
  - `VotingContract.sol`: contrato canonico usado por el flujo real de voto.
  - `BJJ.sol`, `IGroth16Verifier.sol` y `MockGroth16Verifier.sol` como soporte minimo del contrato canonico.
- consola web de auditoria para cadena y contratos, hecha con React + Vite.
- `docker-compose.yml` para desplegar la consola con el mismo formato que `Frontend/`.

## Que ya no vive aqui

- utilidades Python
- dashboard Python
- scripts Python de demo o despliegue

La parte criptografica sigue en `../Circuit-ZK/crypto-core`. Los contratos usan esa linea de trabajo, pero la fuente de verdad on-chain esta en `Blockchain/contracts/`.

## Desarrollo de la consola

```bash
npm install
npm run dev
```

Variables soportadas por Vite:

- `VITE_ELECTION_ADDRESS`: direccion del `VotingContract` a auditar.
- `VITE_VERIFIER_ADDRESS`: direccion opcional del verifier.
- `VITE_REFRESH_INTERVAL_MS`: refresco del panel.
- `VITE_BESU_RPC_URL`: solo para desarrollo local de Vite; en Docker se proxya por Nginx.

## Docker

```bash
docker compose up --build
```

Variables relevantes:

- `BESU_RPC_URL`: upstream RPC al que Nginx reenvia `/rpc`.
- `VITE_ELECTION_ADDRESS`
- `VITE_VERIFIER_ADDRESS`
- `VITE_REFRESH_INTERVAL_MS`

## Contratos

`Circuit-ZK/` sigue compilando, testeando y desplegando los contratos del proyecto, pero ahora lo hace tomando como fuente `../Blockchain/contracts`.

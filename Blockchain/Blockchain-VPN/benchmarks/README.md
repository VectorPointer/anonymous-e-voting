# Besu Benchmarks

Suite de benchmarks para la red local QBFT de Besu usada por el proyecto.

## Objetivos

- Medir latencia y throughput del RPC.
- Observar el impacto de `blockperiodseconds` en inclusión de transacciones.
- Medir escalado del `VotingContract` en despliegue, `castVote`, `submitPartialDecrypt` y `finalizeTally`.
- Estimar límites prácticos por bloque usando `gasUsed` observado.
- Medir recursos agregados al ejecutar varias redes Besu simultáneas.

## Ejecución

Desde `Blockchain/`:

```bash
pnpm run bench:besu
pnpm run bench:besu:quick
pnpm run bench:besu:full
```

`bench:besu` ahora usa el perfil `safe`, pensado para no tumbar una maquina de desarrollo.
El perfil `full` queda reservado para ejecuciones conscientes y exige `--allow-heavy`.

También se puede filtrar por escenario:

```bash
node ./Blockchain-VPN/benchmarks/run-besu-benchmarks.mjs \
  --profile quick \
  --scenario rpc-baseline \
  --scenario multi-network-resources
```

Si necesitas saltarte el freno por RAM local:

```bash
node ./Blockchain-VPN/benchmarks/run-besu-benchmarks.mjs \
  --profile quick \
  --scenario transfer-sweep \
  --force
```

## Escenarios

- `rpc-baseline`
  Mide `web3_clientVersion`, `eth_blockNumber`, `net_peerCount` y `qbft_getValidatorsByBlockNumber`
  con distintos niveles de concurrencia.
- `transfer-sweep`
  Arranca redes temporales con distintos `QBFT_BLOCK_PERIOD_SECONDS` y mide throughput,
  latencia de inclusión y ocupación por bloque para transferencias simples.
- `contract-deploy`
  Despliega `MockGroth16Verifier` + `VotingContract` y mide gas/coste wallclock.
- `contract-vote-scaling`
  Ejecuta `castVote` con `MockGroth16Verifier` para distintos `k` y calcula su coste.
- `contract-tally-scaling`
  Mide `submitPartialDecrypt` y `finalizeTally` para varios `k` y umbrales.
- `multi-network-resources`
  Levanta varias redes Besu simultáneas y captura `docker stats` agregados.
  El benchmark ya no supera el `70%` de la memoria libre detectada (`MemAvailable`) y corta
  el crecimiento antes de rebasar ese presupuesto.

## Salida

Los resultados se escriben en:

- `Blockchain/.cache/besu-benchmarks/<timestamp>/report.json`
- `Blockchain/.cache/besu-benchmarks/<timestamp>/SUMMARY.md`

## Notas

- La suite usa `MockGroth16Verifier` para aislar coste de cadena/contrato frente a la verificación ZK real.
- Para multired se generan configuraciones temporales con puertos e IPs loopback distintos.
- Los límites por bloque se estiman a partir del `gasLimit` del bloque y el `gasUsed` mediano observado.
- Los contenedores Besu de benchmark se lanzan con límites de memoria y PIDs para reducir el riesgo de dejar inutilizable la máquina.
- Por defecto no se fuerza ningún `memory-swap`: la suite no asume que el host tenga swap disponible.
- Los perfiles `safe` y `quick` hacen menos trabajo y levantan menos redes que la versión inicial de la suite.
- El escenario `multi-network-resources` calcula un techo dinámico a partir de `MemAvailable`
  y del límite de memoria por contenedor para no pasar del `70%` de la memoria libre del host.

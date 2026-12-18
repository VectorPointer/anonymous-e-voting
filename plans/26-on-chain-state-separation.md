# P26-ON-CHAIN-STATE-SEPARATION — Separación canónica de estado on-chain y artefactos crypto

| Campo | Valor |
|---|---|
| Tipo | Arquitectura / modelo de datos / refactor P0 |
| Alcance | `Backend`, `Shared/internal-api`, `Shared/crypto`, `Frontend`, audit/API contracts |
| Estado | Proposed |
| Prioridad | P0 antes del primer cliente real; recomendado antes de demo pública honesta |
| Relacionado | P03-INTERNAL-API, P06-AUDIT-OBSERVABILITY, P11-SNAPSHOT-ANCHOR, P12-SIGNED-ARTIFACT-CHAIN, P13-RELAYER-RUNTIME, P14-PREMIUM-NETWORK, P24-CEREMONIES-BLOCKCHAIN-OPERATIONAL-REFACTOR |

## Objetivo

Separar de forma definitiva el estado on-chain de una elección de los artefactos
crypto reconstruibles. El resultado final debe ser un modelo profesional para un
SaaS blockchain multi-tenant y multi-chain, aunque la demo inicial opere una sola
chain y una sola votación con perfil premium.

Este plan es un **refactor estructural**, no una acumulación de parches. La
implementación correcta elimina los workarounds actuales y deja invariantes claras
en tipos, base de datos, API interna, API pública y tests.

## Problema

`elections.artifactsConfig` mezcla dos categorías con ciclos de vida distintos:

| Categoría | Ejemplos | Quién escribe | ¿Se puede reconstruir? |
|---|---|---|---|
| Artefactos crypto | `voteKeysBundleUrl`, `cryptoCore`, `merkleTreeDepth`, `tallyPublicKey`, `relayerUrl` | `synchronizeArtifacts` / builder crypto | Sí |
| Estado on-chain | `chainRef`, `chainId`, `electionContract`, `verifierContract`, `snapshotAnchor`, `deployment` | import verificado del deployment | No; es evidencia histórica |

Al estar todo en el mismo JSON, cualquier reconstrucción de artefactos crypto puede
sobrescribir información on-chain ya verificada. Eso rompe el flujo después del
deployment, degrada la auditabilidad y dificulta escalar a varias chains.

## Decisión Arquitectónica

1. `artifactsConfig` pasa a representar **solo artefactos crypto reconstruibles**.
2. `onChainState` pasa a representar **solo evidencia on-chain verificada**.
3. `chainRef` identifica la cadena operacional usada por el Relayer y la operación SaaS.
4. `chainId` identifica la EVM chain real y siempre es decimal numérico como string.
5. La API pública y la API interna nunca infieren estado on-chain desde artefactos crypto.
6. No se añaden workarounds de compatibilidad salvo una migración explícita si hay datos que conservar.
7. No hay valores predefinidos, defaults silenciosos ni inferencias desde `env` para datos on-chain. Todo valor requerido viene de configuración tipada, input operativo validado o evidencia del deployment.

Esta separación alinea el Backend con P13/P24: `chainRef` es la referencia operativa
multi-chain; `chainId` es solo el identificador EVM. En la demo habrá un único
`chainRef` local/premium, pero el modelo no debe codificar esa limitación.

## Modelo Objetivo

### `ElectionCryptoArtifactsConfig`

Sustituye semánticamente al `ElectionArtifactsConfig` actual. No contiene contratos,
deployment ni snapshot anclado.

```typescript
export interface ElectionCryptoArtifactsConfig {
  status: 'pending' | 'ready' | 'failed'
  specVersion: ProtocolSpecVersion
  candidateCount: number
  merkleTreeDepth: number
  merkleTreeCapacity: number
  votesPerVoter: number
  voteKeysBundleUrl: string | null
  voteKeysBundleHash: string | null
  cryptoCore: CryptoCoreArtifactsConfig
  relayerUrl: string | null
  bundleVersion: string | null
  tallyPublicKey?: string | null
  preparedAt?: string | null
  buildError?: string | null
  specId?: string | null
  artifactIntegrity?: CryptoArtifactIntegrity | null
  rpcUrl?: string | null
}
```

`rpcUrl` es configuración operativa de preparación/verificación local. No es
evidencia on-chain y no debe aparecer en el bundle público salvo que un contrato
público lo exija explícitamente.

### `OnChainElectionState`

```typescript
export interface OnChainElectionState {
  chainRef: string                 // e.g. "premium-local", "tenant-acme-prod"
  chainId: string                  // siempre decimal numérico: "1337", "1", etc.
  electionContract: string         // 0x-prefixed, checksummed
  verifierContract: string         // 0x-prefixed, checksummed
  snapshotAnchor: CensusSnapshotAnchor
  deployment: ElectionDeploymentInfo
  importedAt: string               // ISO timestamp del import verificado
  importedBy: string | null        // service/operator si se conoce
}
```

Reglas:

- `chainRef` se resuelve desde la operación de deployment o configuración tipada, no desde el browser y nunca desde un default hardcodeado.
- `chainId` se obtiene del deployment/RPC real (`eth_chainId`) y se valida contra `snapshotAnchor.chainId`.
- `snapshotAnchor` es el resultado de verificar on-chain el freeze de censo.
- `deployment` contiene tx/block/deployer/verifier kind, y se conserva como evidencia.
- Si falta cualquier dato obligatorio, la operación falla rápido con un error explícito; no se completa con valores por defecto.

### Schema

```typescript
onChainState: jsonb('on_chain_state').$type<OnChainElectionState>(),
```

La columna es nullable porque antes del deployment no existe estado on-chain.

## Invariantes

```text
onChainState === null       => no hay deployment verificado para esa elección
onChainState !== null       => contrato desplegado, censo anclado y estado verificado
artifactsConfig             => solo artefactos crypto reconstruibles
synchronizeArtifacts        => puede escribir artifactsConfig, nunca onChainState
importDeployedContracts     => puede escribir onChainState, nunca artifactsConfig
buildInternalElectionConfig => combina artifactsConfig ready + onChainState verificado
buildElectionPublicBundle   => combina artifactsConfig ready + onChainState verificado
```

No se aceptan parches que copien `snapshotAnchor`, `deployment`, `electionContract`,
`verifierContract` o `chainId` de vuelta a `artifactsConfig`.

## Garantía De Inmutabilidad

`onChainState` es escritura única con idempotencia:

- Si `onChainState` es `null`, `importDeployedContracts` puede escribirlo tras verificar on-chain.
- Si ya existe y el nuevo import es byte-a-byte equivalente en los campos canónicos, la operación es idempotente y devuelve OK.
- Si ya existe y cualquier campo canónico difiere, se rechaza con `409 Conflict` y evento de audit.
- La escritura ocurre en transacción con bloqueo de fila para evitar carreras con jobs o endpoints concurrentes.

Campos canónicos para comparar: `chainRef`, `chainId`, `electionContract`,
`verifierContract`, `snapshotAnchor`, `deployment.blockNumber`, `deployment.blockHash`
y `deployment.txHash`.

## API Y Contratos

### Backend response

`ElectionResponse` añade:

```typescript
onChainState: OnChainElectionState | null
```

Durante el refactor no se debe mantener el estado on-chain duplicado en
`artifactsConfig`. Si el Frontend necesita mostrar contratos, debe leer
`election.onChainState` o `censusSnapshotStatus.anchor`.

### API interna P03

`InternalElectionConfig` se construye desde dos fuentes:

- `artifactsConfig`: `voteKeysBundleUrl`, `voteKeysBundleHash`.
- `onChainState`: `chainRef`, `chainId`, `electionAddress`.

El contrato objetivo debe incluir `chainRef`:

```typescript
export interface InternalElectionConfig {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainId: number
  readonly electionAddress: string
  readonly voteKeysBundleUrl: string
  readonly voteKeysBundleHash: string
}
```

El ETag de este endpoint debe incluir `updatedAt`, `onChainState.chainRef`,
`onChainState.chainId`, `onChainState.electionContract` y el hash del bundle de
claves. Si falta `onChainState`, el endpoint debe responder error de precondición,
no inventar valores desde env.

### Bundle público P12

El bundle público sigue exponiendo `electionContract`, `verifierContract` y
`chainId`, pero esos valores se leen de `onChainState`, no de `artifactsConfig`.

La estructura pública puede seguir teniendo `artifactsConfig` como objeto combinado
para compatibilidad de formato de bundle, pero se construye en memoria a partir de:

```text
publicArtifactsConfig = cryptoArtifacts + selected onChainState fields
```

No se persiste ese objeto combinado en DB.

## Cambios Requeridos

1. **`Backend/src/db/schema/elections.ts`**
   - Añadir `onChainState`.
   - Tipar `artifactsConfig` con el nuevo tipo crypto-only.

2. **Migración / reset pre-producción**
   - Si hay datos que conservar: backfill desde `artifactsConfig.snapshotAnchor` y `artifactsConfig.deployment` hacia `on_chain_state`.
   - Si no hay datos que conservar: documentar reset explícito de DB local/staging.
   - En ambos casos, eliminar la dependencia de los campos legacy después del refactor.

3. **`Backend/src/types/index.ts` y `Shared/crypto`**
   - Introducir `ElectionCryptoArtifactsConfig` y `ReadyElectionCryptoArtifactsConfig`.
   - Introducir `OnChainElectionState`.
   - Eliminar del tipo crypto-only: `electionContract`, `verifierContract`, `chainId`, `deployment`, `snapshotAnchor`.
   - Ajustar el tipo público para que sea un DTO construido, no el tipo persistido.

4. **`Backend/src/services/elections.service.ts`**
   - `synchronizeArtifacts` y `buildArtifacts` solo escriben `artifactsConfig`.
   - `importDeployedContracts` verifica el anchor y escribe solo `onChainState`.
   - `persistDeployedContracts` se renombra a algo explícito como `persistOnChainState`.
   - La persistencia se hace con transacción, row lock e idempotencia.
   - Eliminar `finalArtifactsConfig` y cualquier reinyección de campos on-chain.

5. **`Backend/src/services/elections/election-normalization.ts`**
   - Normalizar solo artefactos crypto.
   - Eliminar propagación de `snapshotAnchor` y `deployment`.
   - Rechazar campos on-chain si aparecen en `artifactsConfig` después del refactor.

6. **`Backend/src/services/elections/internal-election-config.ts`**
   - Recibir `onChainState` como parámetro obligatorio.
   - Leer `chainRef`, `chainId` y `electionContract` desde `onChainState`.
   - Eliminar cualquier fallback a `env.CHAIN_ID`, aliases como `local` o `artifacts.chainId`.

7. **`Backend/src/routes/internal/elections.routes.ts`**
   - Calcular ETag con `artifactsConfig + onChainState`.
   - Responder error claro si la elección no tiene deployment verificado.

8. **`Backend/src/services/elections/election-public.ts`**
   - `serializeElectionRecord` expone `onChainState`.
   - `censusSnapshotStatus` usa `onChainState?.snapshotAnchor`.
   - `buildElectionPublicBundle` recibe `onChainState` y usa sus contratos/chainId.

9. **`Backend/src/services/audit.service.ts`**
   - Leer `chainRef`, `chainId`, `electionContract`, `verifierContract` de `onChainState`.
   - No depender de `artifactsConfig` para evidencia on-chain.

10. **`Backend/src/services/jobs/handlers/deploy-contract.handler.ts`**
    - Detectar deployment existente mirando `onChainState`.
    - Finalizar escribiendo `onChainState` mediante el servicio central.
    - Pasar `chainRef` explícito desde configuración/job/deployment artifact.
    - Rechazar el job si `chainRef` no está presente o no coincide con la configuración tipada esperada.

11. **`Shared/internal-api/contracts.d.ts`**
    - Añadir `chainRef` a `InternalElectionConfig`.
    - Mantener contratos versionados según P03 si el cambio es incompatible para consumidores externos.

12. **`Frontend/src/types` y parsers**
    - Añadir `onChainState` a `Election`.
    - Dejar de esperar `snapshotAnchor` dentro de `artifactsConfig`.
    - Mostrar contratos/chain desde `onChainState` cuando existan.

13. **Tests**
    - Test unitario: `synchronizeArtifacts` no lee ni escribe `onChainState`.
    - Test unitario: `importDeployedContracts` no modifica `artifactsConfig`.
    - Test de idempotencia: reimport idéntico OK, reimport distinto 409.
    - Test interno: relayer config usa `chainRef` y `onChainState.chainId`.
    - Test público: bundle usa contratos desde `onChainState`.
    - Test lifecycle: setup → DKG/import → freeze → deploy/import → openRegistration → vote → tally.

## Demo Premium De Una Chain

Para la demo se permite operar una única chain y una única votación, con semántica
premium. Eso no cambia el modelo:

- Se declara un único `chainRef` en la configuración del escenario de demo; no vive hardcodeado en el código.
- Ese `chainRef` apunta a la Besu local/VPN de la demo.
- Todas las elecciones de demo usan esa chain si la capability/config lo permite.
- El código no asume que solo existe una chain.
- No se guardan aliases como `local` en `onChainState.chainId`; `chainId` siempre es numérico.
- Los únicos valores de conveniencia permitidos están en fixtures de tests o en el escenario de happy path demo, nunca en lógica productiva.

Esto permite llegar rápido a demo sin introducir deuda que bloquee P13/P14/P18.

## Definition Of Done

- `elections.on_chain_state` existe y está tipada.
- `artifactsConfig` no contiene `electionContract`, `verifierContract`, `chainId`, `snapshotAnchor` ni `deployment`.
- `synchronizeArtifacts` no lee ni escribe `onChainState`.
- `importDeployedContracts` escribe solo `onChainState` y es idempotente.
- `onChainState` incluye `chainRef` y `chainId` numérico real.
- `InternalElectionConfig` usa `chainRef`, `onChainState.chainId` y `onChainState.electionContract`.
- `censusSnapshotStatus` se calcula desde `onChainState?.snapshotAnchor`.
- `buildElectionPublicBundle` usa contratos y chain desde `onChainState`.
- `auditService` usa `onChainState` para evidencia on-chain.
- Frontend parsea y usa `onChainState`.
- Los workarounds actuales de reinyección/propagación on-chain en `artifactsConfig` están eliminados.
- No hay fallbacks a `env.CHAIN_ID`, valores hardcodeados, defaults silenciosos ni aliases como `local` en APIs internas o bundles.
- El happy path demo premium de una chain pasa end-to-end.
- TypeScript compila y los tests relevantes de Backend/Frontend pasan.

## Fuera De Alcance

- Operar múltiples chains reales en producción: P13/P14.
- Kubernetes y drivers de runtime: P18/P24.
- Rediseñar el formato completo del bundle final: P12.
- Cambiar el protocolo criptográfico o los circuitos: P09/P10.

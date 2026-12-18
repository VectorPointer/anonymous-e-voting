# P11-SNAPSHOT-ANCHOR — Anclaje on-chain del censo congelado

| Campo | Valor |
|---|---|
| Tipo | Criptografía / protocolo |
| Alcance | CA, Backend, contrato `ElectionAnchor` |
| Estado | Final |
| Prioridad | P0 — necesario para que `merkleRoot` del circuito sea fiable |

## Objetivo

Comprometer públicamente el conjunto de votantes habilitados antes de abrir la
votación, con firma de la CA, anclaje on-chain y posibilidad de verificación
independiente. El `merkleRoot` que consume el circuito (P09) no puede ser cambiado
después de abrir votación.

## Modelo

### Entradas

- Lista de votantes registrados con su commitment público (resultado de
  registro previo).
- `protocolElectionId`.
- `kid` del keyset de firma de la CA (P05).

### Estructuras

- Árbol Merkle binario sobre los `commitment` ordenados.
- `merkleRoot`: bytes32.
- `snapshotHash`: hash del payload completo del snapshot (incluye orden, total,
  parámetros del árbol, `protocolElectionId`).

### Firma EIP-712

```
domain: { name: "PTI-Snapshot", version: "1", chainId, verifyingContract }
types:  Snapshot {
  protocolElectionId: bytes32,
  merkleRoot: bytes32,
  snapshotHash: bytes32,
  voterCount: uint256,
  caKid: string,
  freezeTimestamp: uint256
}
```

Firmado por la CA con el `kid` activo.

### Anclaje on-chain

Contrato `ElectionAnchor`:

```solidity
function freezeCensus(
  bytes32 protocolElectionId,
  bytes32 merkleRoot,
  bytes32 snapshotHash,
  uint256 voterCount,
  bytes calldata caSignature,
  string calldata caKid
) external onlyOperator;
```

- Verifica firma contra la clave pública registrada para `caKid`.
- Emite evento `CensusFrozen(protocolElectionId, merkleRoot, snapshotHash)`.
- Una vez emitido, `merkleRoot` para esa elección es inmutable.
- `BallotBox` rechaza votos si no hay `CensusFrozen` previo o si el `merkleRoot`
  del proof no coincide.

## Generación

`pti ops freeze-census <portalElectionId>` ejecuta:

1. Lectura del censo final desde CA.
2. Cálculo determinista del árbol (orden lexicográfico del commitment).
3. Cálculo de `merkleRoot` y `snapshotHash`.
4. Firma EIP-712 con `kid` activo de la CA.
5. Publicación del payload firmado en sink público (bundle parcial, P12).
6. Llamada a `ElectionAnchor.freezeCensus`.
7. Audit log con `result`, `tx_hash`, `merkleRoot`, `snapshotHash`.

Idempotencia: si ya hay `CensusFrozen` con el mismo `merkleRoot`, la operación
se considera correcta y no reintenta.

## Verificación independiente

- `pti audit verify-snapshot <bundle>` recalcula el árbol desde el payload y
  comprueba que el `merkleRoot` coincide y que la firma de la CA es válida con
  un `kid` listado en el bundle.
- Cualquier votante puede verificar su inclusión con un proof Merkle generado
  por la CA o por un mirror público.

## Distribución del snapshot

- Sink primario: artefacto público firmado en `https://app.<root>/elections/<id>/snapshot.json`.
- Sink secundario: incluido en el bundle final de la elección (P12).
- Espejo opcional: IPFS u otro almacenamiento direccionable por contenido.

## Caso de errores antes del freeze

- Detectar duplicado de commitment: rechazar `freeze-census` y exigir corrección
  en CA.
- Detectar votante reportado pero faltante: alerta, no se ejecuta freeze.
- Validaciones obligatorias antes de firmar; el comando falla con código no-cero
  y nada se publica.

## Cambio de censo después del freeze

- No permitido. Si por una razón excepcional un cliente requiere correcciones,
  se cancela la elección y se inicia una nueva con `protocolElectionId` distinto;
  audit log y comunicación al votante explican el motivo.

## Estado final esperado

- `pti ops freeze-census` operativa, idempotente, con firma EIP-712 y anclaje
  on-chain.
- `BallotBox` rechaza votos si no hay snapshot anclado.
- Verificador `pti audit verify-snapshot` reproduce el `merkleRoot` desde el bundle.
- Test E2E: censo de N votantes → freeze → vote → tally → bundle verificable
  end-to-end.
- Documento `docs/snapshot-anchor.md` con el detalle.

## Riesgos

- **Cambio de `caKid` en mitad de freeze**: rotación bloqueada durante la ventana
  de freeze (audit log + lock procedural).
- **Reorg de la chain**: esperar `N` confirmaciones antes de considerar el
  freeze finalizado; `N` configurable por chainRef.
- **Snapshot voluminoso**: para censos > M, el payload se firma por chunks con
  un Merkle de chunks; raíz top-level se firma. El árbol Merkle de votantes
  no cambia.

## Fuera de alcance

- Pruebas de descifrado: `P10-TALLY-CRYPTO`.
- Firma del bundle completo: `P12-SIGNED-ARTIFACT-CHAIN`.
- Hardening de la CA y rotación de `caKid`: `P05-AUTH-IDENTITY-HARDENING`.

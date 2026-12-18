# P01-IDENTITY-NAMING — Identidad, identificadores y naming canónico

| Campo | Valor |
|---|---|
| Tipo | Arquitectura / contratos entre módulos |
| Alcance | Backend, Frontend, CA, Relayer, TrusteeRouter, Blockchain, Shared, DevOps, docs |
| Estado | Final — fuente de verdad de naming |
| Prioridad | P0 (gate de cualquier cambio que cruce módulos) |
| Refuerza | `../docs/reference/naming.md` |

## Objetivo

Eliminar ambigüedad de identificadores y nombres en todo el repositorio. Un lector
debe poder mirar una firma de función, un payload o una tabla y saber al instante
qué representa cada identificador, sin interpretar contexto.

## Identificadores canónicos

Cada concepto tiene exactamente un nombre. No hay aliases. No hay nombres legacy.

| Concepto | Nombre canónico | Tipo | Origen |
|---|---|---|---|
| Elección como entidad de portal | `portalElectionId` | UUID v4 | Backend al crear elección |
| Elección dentro del protocolo cripto | `protocolElectionId` | bytes32 (BN254 field) | `generateCanonicalProtocolElectionId()` |
| Red operacional del Relayer | `chainRef` | string `^[a-z0-9-]+$` | `premium-<portalElectionId>` o `free-main` |
| Red EVM | `chainId` | uint64 | Genesis Besu |
| Contrato de elección | `electionAddress` | `0x[a-fA-F0-9]{40}` | Deploy on-chain |
| Trustee | `trusteeId` | string en `{empresa,auditoria,isego,...}` | Configuración trustees |
| Voto único | `nullifier` | bytes32 | Derivado del secreto del votante |
| Recibo de voto | `receiptHash` | bytes32 | Hash del payload firmado |
| Snapshot de censo | `snapshotHash` | bytes32 | SHA-256 del frozen snapshot |
| Raíz Merkle del censo | `merkleRoot` | bytes32 | Reconstruido del snapshot |
| Bundle público de claves de voto | `voteKeysBundleHash` | bytes32 | Hash del bundle firmado |

## Reglas

1. **Sin sinónimos**. Si un módulo expone `electionId` como nombre genérico, su tipo
   debe ser uno de `portalElectionId` o `protocolElectionId` y debe documentarse en
   el contrato del endpoint.
2. **Sin transformaciones tácitas**. Conversiones entre `portalElectionId` y
   `protocolElectionId` solo ocurren en sitios marcados (`generateCanonicalProtocolElectionId`,
   `Backend/src/services/elections/election-public.ts`).
3. **`tier` ≠ `chainRef`**. `tier` es un atributo del producto (`premium`, `free`).
   `chainRef` es la identidad operacional de una red.
4. **Direcciones siempre en lowercase con prefijo `0x`**. Validar al ingresar.
5. **Nombres en inglés en código y APIs**. Comentarios y docs operativos pueden ser
   en español si el módulo lo es; los identificadores no.
6. **Type-only imports** desde `Shared` para los tipos de identidad. Cualquier módulo
   que reimplemente un tipo de identidad rompe el contrato.

## Tipos compartidos (`Shared/`)

```ts
// Shared/src/identity/types.ts
export type PortalElectionId = string & { __brand: 'portal-election-id' };
export type ProtocolElectionId = `0x${string}` & { __brand: 'protocol-election-id' };
export type ChainRef = string & { __brand: 'chain-ref' };
export type TrusteeId = string & { __brand: 'trustee-id' };
export type Nullifier = `0x${string}` & { __brand: 'nullifier' };
export type ReceiptHash = `0x${string}` & { __brand: 'receipt-hash' };
export type SnapshotHash = `0x${string}` & { __brand: 'snapshot-hash' };
export type MerkleRoot = `0x${string}` & { __brand: 'merkle-root' };
```

Cada nombre tiene una *parser function* asociada (`parsePortalElectionId(input): PortalElectionId`) que valida formato. La construcción de un valor de identidad fuera del módulo Shared está prohibida.

## Convenciones por capa

- **Rutas HTTP**: `:portalElectionId` en URLs administrativas; nunca `:id` ni `:electionId`.
- **Eventos on-chain**: `protocolElectionId`, `nullifier`, `electionAddress`.
- **DB**: columnas `portal_election_id`, `protocol_election_id`, `chain_ref`, `chain_id`, `election_address`. Sin campos `id` ambiguos en tablas de dominio (excepto PK numérica si ya existe).
- **Logs**: incluir siempre `portalElectionId` y, cuando aplique, `chainRef` y `electionAddress`.
- **Audit trail**: `actor`, `command`, `portalElectionId`, `chainRef` cuando exista.

## Estado final esperado

- Un lint check (`scripts/check-naming.mjs`) detecta uso de nombres prohibidos
  (`electionId` sin contexto, `voteId`, `id` como identificador de elección en
  contrato externo). El check corre en CI.
- `../docs/reference/naming.md` se reduce a la tabla de identificadores y un diff respecto a este plan.
- Tests de contrato (`Shared/test/identity-types.test.ts`) verifican que los parsers rechazan inputs inválidos.
- README de cada módulo enumera, en su propia sección "Identifiers", qué identidades expone y consume.

## Riesgos

- **Falso sentido de seguridad de los brand types**: TypeScript los borra en runtime.
  Mitigación: cada parser valida formato y rechaza con un error tipado.
- **Migración rompe consumidores externos**: el repo está pre-producción; no hay
  consumidores externos. Si surgieran, este plan se aplica antes que el primero.

## Fuera de alcance

- Modelo de producto (`tier`, capacidades): ver `P19-EDITIONS-CAPABILITIES`.
- Personalización por cliente: ver `P20-MODULAR-CUSTOMIZATIONS`.
- Separación API pública/interna: ver `P03-INTERNAL-API`.

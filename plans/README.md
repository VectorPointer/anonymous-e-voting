# Planes

Cada documento en [`plans/`](./) describe el **estado final esperado** de
una capacidad del producto, no un plan intermedio. Numeración correlativa por
orden lógico de adopción: fundamentos primero, criptografía y operación
después, evolución de producto al final.

## Convenciones

- Estado por defecto: **Final** (descripción end-state). Lo que existe hoy en
  el repo es una aproximación parcial; cada plan enumera su Definition of Done.
- Prioridad indica cuándo es obligatorio:
  - **P0**: requisito antes de operar elecciones reales con valor.
  - **P1**: requisito antes del segundo cliente o del segundo año.
  - **P2/P3**: evolución programada.

## Índice

| Código | Tipo | Estado | Prioridad | Documento |
|---|---|---|---|---|
| P01-IDENTITY-NAMING | Arquitectura / deuda | Final | P0 | [01-identity-naming.md](./01-identity-naming.md) |
| P02-CONFIG-TOOLING | DevOps / DX | Final | P0 | [02-config-tooling.md](./02-config-tooling.md) |
| P03-INTERNAL-API | Arquitectura / seguridad | Final | P0 | [03-internal-api.md](./03-internal-api.md) |
| P04-INTERNET-SECURITY | Despliegue / seguridad | Final | P0 | [04-internet-security.md](./04-internet-security.md) |
| P05-AUTH-IDENTITY-HARDENING | Seguridad / aplicación | Final | P0 | [05-auth-identity-hardening.md](./05-auth-identity-hardening.md) |
| P06-AUDIT-OBSERVABILITY | Operación / cumplimiento | Final | P0 | [06-audit-observability.md](./06-audit-observability.md) |
| P07-INCIDENT-RECOVERY | Continuidad / seguridad | Final | P0 | [07-incident-recovery.md](./07-incident-recovery.md) |
| P08-COMPLIANCE-DATA-LIFECYCLE | Cumplimiento / privacidad | Final | P0 | [08-compliance-data-lifecycle.md](./08-compliance-data-lifecycle.md) |
| P09-ZK-CIRCUIT-MPC | Criptografía / ceremonia | Final | P0 | [09-zk-circuit-mpc.md](./09-zk-circuit-mpc.md) |
| P10-TALLY-CRYPTO | Criptografía / protocolo | Final | P0 | [10-tally-crypto.md](./10-tally-crypto.md) |
| P11-SNAPSHOT-ANCHOR | Criptografía / protocolo | Final | P0 | [11-snapshot-anchor.md](./11-snapshot-anchor.md) |
| P12-SIGNED-ARTIFACT-CHAIN | Criptografía / integridad | Final | P0 | [12-signed-artifact-chain.md](./12-signed-artifact-chain.md) |
| P13-RELAYER-RUNTIME | Runtime / fiabilidad | Final | P0 | [13-relayer-runtime.md](./13-relayer-runtime.md) |
| P14-PREMIUM-NETWORK | Infraestructura / red | Final | P0 | [14-premium-network.md](./14-premium-network.md) |
| P15-RELEASE-SUPPLY-CHAIN | Build / seguridad | Final | P0 | [15-release-supply-chain.md](./15-release-supply-chain.md) |
| P16-OPS-RUNBOOKS | Operación / docs | Final | P0 | [16-ops-runbooks.md](./16-ops-runbooks.md) |
| P17-CLIENT-KIT-EXTERNAL | Distribución / cliente | Final | P0 | [17-client-kit-external.md](./17-client-kit-external.md) |
| P18-K8S-FUTURE | Infraestructura / escala | Final | P2 | [18-k8s-future.md](./18-k8s-future.md) |
| P19-EDITIONS-CAPABILITIES | Producto / negocio | Final | P0 (premium) | [19-editions-capabilities.md](./19-editions-capabilities.md) |
| P20-MODULAR-CUSTOMIZATIONS | Producto / arquitectura | Final | P1 | [20-modular-customizations.md](./20-modular-customizations.md) |
| P21-FREE-FUTURE | Producto / evolución | Final | P3 | [21-free-future.md](./21-free-future.md) |
| P22-LOCALHOST-WORKFLOW | DevEx / QA | Proposed | P0 | [22-localhost-workflow.md](./22-localhost-workflow.md) |
| P23-SH-TO-PTI-TRANSITION | DevEx / producto / seguridad operativa | En curso | P0 | [23-sh-to-pti-transition.md](./23-sh-to-pti-transition.md) |
| P24-CEREMONIES-BLOCKCHAIN-OPERATIONAL-REFACTOR | Arquitectura / DevOps / seguridad operativa | En curso (Fase 0+1+2+3 parcial) | P0 | [24-ceremonies-blockchain-operational-refactor.md](./24-ceremonies-blockchain-operational-refactor.md) |
| P25-CRYPTO-CORE-NPM-PACKAGE | Distribución / open-source / build | Proposed | P0 | [25-crypto-core-npm-package.md](./25-crypto-core-npm-package.md) |
| P26-ON-CHAIN-STATE-SEPARATION | Arquitectura / modelo de datos | Proposed | P0 | [26-on-chain-state-separation.md](./26-on-chain-state-separation.md) |
| P27-BESU-LIFECYCLE-STORAGE | Arquitectura / runtime / DevOps | Proposed | P0 | [27-besu-lifecycle-storage.md](./27-besu-lifecycle-storage.md) |

## Material de referencia

- [`../docs/reference/naming.md`](../docs/reference/naming.md): fuente de verdad de naming, identidades y producto.
- [`../docs/reference/voting-protocol.md`](../docs/reference/voting-protocol.md): especificación normativa del protocolo de voto.
- [`../docs/reference/potential-vulnerabilities.md`](../docs/reference/potential-vulnerabilities.md): seguimiento de vulnerabilidades potenciales abiertas.

## Runbooks operativos vigentes

Runbooks ejecutables en [`docs/`](../docs/):

- [`../docs/runbooks/development.md`](../docs/runbooks/development.md)
- [`../docs/runbooks/localhost-demo.md`](../docs/runbooks/localhost-demo.md)
- [`../docs/runbooks/isego-operations.md`](../docs/runbooks/isego-operations.md)
- [`../docs/runbooks/external-operations.md`](../docs/runbooks/external-operations.md)
- [`../docs/runbooks/internet-demo.md`](../docs/runbooks/internet-demo.md)

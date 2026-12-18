# Blockchain-VPN

Módulo DevOps para levantar una red Besu privada QBFT por elección sobre una VPN
WireGuard full mesh. En P23 se opera mediante `pti`; los scripts Bash de esta
carpeta son fallback interno hasta completar la migración a `Shared/cli`.

## Requisitos por host

- Ubuntu/Debian
- Docker Engine
- WireGuard (`wg`, `wg-quick`)
- `jq`, `openssl`, `sha256sum`, `curl`
- `bash` 4+

## Arquitectura

```
┌─────────────────────────────────────────────────────┐
│                 Plano WireGuard (estable)            │
│   ISEGO (10.10.0.1) ←→ Empresa (10.10.0.2)          │
│   ISEGO (10.10.0.1) ←→ Auditora (10.10.0.3)         │
│   Empresa (10.10.0.2) ←→ Auditora (10.10.0.3)       │
└─────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────┐
│           Plano Besu (efímero por elección)          │
│   ISEGO:    rpc, validator-1, validator-2            │
│   Empresa:  validator-empresa                        │
│   Auditora: validator-auditora                       │
└─────────────────────────────────────────────────────┘
```

- 4 validadores QBFT fijos por elección.
- Peering Besu exclusivamente por IPs WireGuard.
- Único RPC oficial: nodo `rpc` de ISEGO, en su IP de la VPN.
- 1 red Besu por elección con `chainId` propio.
- No hay contenedor `bootnode`: `static-nodes.json` es la fuente de verdad del peering.

## Documentación

- [`PARAMETERS.md`](./PARAMETERS.md): catálogo de parámetros y rutas reales.
- Runbook ISEGO: [`../../docs/runbooks/isego-operations.md`](../../docs/runbooks/isego-operations.md).
- Runbook externo: [`../../docs/runbooks/external-operations.md`](../../docs/runbooks/external-operations.md).
- Checklist demo internet: [`../../docs/runbooks/internet-demo.md`](../../docs/runbooks/internet-demo.md).

## Configuración (P22.1)

Todos los scripts P0 cargan la configuración con `--config <file>`. No hay
defaults silenciosos. Ejemplos en `config/examples/`.

```bash
mkdir -p ops
cp config/examples/ops.isego.env.example ops/isego.env
```

Edita cada placeholder antes de ejecutar.

## Flujo Resumido

1. Bootstrap único en cada host:
   - ISEGO: `./isego/init-isego.sh --config ./ops/isego.env`
   - Externo: `./external/bootstrap-node.sh --config ./external/<role>.env`
2. Recoger `node-registration.json` de cada externo en ISEGO y generar
   `wg0-*.conf` con `npm run pti -- ops network wireguard generate --config ./ops/isego.env --out ./wg-configs`.
3. Activar WireGuard en las tres VMs y comprobar `ping 10.10.0.X` cruzados.
4. Preparar la elección en ISEGO (`./isego/prepare-election.sh ...`) y
   distribuir el bundle firmado a Empresa y Auditora.
5. Arrancar la elección en ISEGO (`./isego/start-election.sh ...`) y luego
   los validadores externos (`./external/start-election.sh ...`).
6. `check-election.sh` verifica chainId, validadores QBFT y `peerCount`.

Para los comandos exactos consulta `docs/runbooks/isego-operations.md` y
`docs/runbooks/external-operations.md`.

## Prueba en localhost

Existen scripts de desarrollo para validar la capa Besu en un solo host sin WireGuard real.

```bash
# Solo arrancar la red Besu QBFT (5 nodos en loopback):
./besu-network.sh --clean

# Red Besu + despliegue del VotingContract + configuración del Relayer:
./deploy-vote-stack.sh --portal-election-id <uuid-del-backend>
```

Estos scripts son development-only (allowlisted por `scripts/tooling-check.sh`). No se usan en internet.

## Estructura de ficheros

```
Blockchain-VPN/
├── common/
│   ├── config.sh              # P22.1 explicit config loader
│   ├── defaults.env.example   # Documentación de claves operativas
│   └── lib.sh                 # Biblioteca compartida bash
├── isego/
│   ├── init-isego.sh
│   ├── prepare-election.sh
│   ├── start-election.sh
│   ├── stop-election.sh
│   ├── archive-election.sh
│   ├── check-election.sh
│   ├── register-relayer-chain.sh
│   └── templates/
│       ├── config-rpc.toml
│       └── config-validator.toml
├── external/
│   ├── bootstrap-node.sh
│   ├── start-election.sh
│   ├── stop-election.sh
│   └── archive-election.sh
├── besu-network.sh
├── deploy-vote-stack.sh
├── README.md
└── PARAMETERS.md
```

El estado por eleccion se escribe bajo `BESU_BASE_DATA_DIR/chains/<chainRef>/`.
El material estable del operador (`isego/`, `empresa/`, `auditora/`) permanece en
`BESU_BASE_DATA_DIR/<role>/` y no se empaqueta como chaindata de una eleccion.

## Por qué WireGuard y no Besu público

Besu tiene un mecanismo de discovery P2P y parámetros de NAT, pero no aporta
NAT hole punching fiable ni una capa de seguridad equivalente a WireGuard.
Para una elección premium auditada conviene una topología determinista: peers
conocidos, IPs privadas fijas y sin discovery público.

El único puerto que cada organización abre a internet es **WireGuard UDP
51820**. Besu P2P y Besu RPC nunca se exponen a internet.

## Roles de los nodos Besu

| Rol | Organización | Valida | RPC | Función |
|---|---|---|---|---|
| `rpc` | ISEGO | No | Sí, privado (VPN) | Única entrada JSON-RPC. La consumen Backend, Relayer y deploy. Bind a IP WireGuard de ISEGO, nunca a `0.0.0.0`. |
| `validator-isego-1/2` | ISEGO | Sí | No | Validadores QBFT. Producen bloques, no exponen RPC. |
| `validator-empresa` | Empresa | Sí | No | Validador externo premium. Sin RPC. |
| `validator-auditora` | Auditora | Sí | No | Validador externo premium. Sin RPC. |

## Seguridad

- Claves privadas (WG y Besu) nunca salen del host que las genera.
- Bundles firmados con RSA-2048 y verificados antes de arrancar.
- Checksums SHA256 dentro de cada bundle.
- Besu solo hace peering por IPs WireGuard.
- RPC solo accesible por VPN (bind a IP WG de ISEGO).
- Único puerto público por organización: UDP de WireGuard.

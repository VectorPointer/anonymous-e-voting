# P14-PREMIUM-NETWORK — Besu QBFT sobre WireGuard, topología premium

| Campo | Valor |
|---|---|
| Tipo | Infraestructura / red / blockchain |
| Alcance | Hyperledger Besu, WireGuard, hosts ISEGO y empresa, observabilidad |
| Estado | Final |
| Prioridad | P0 antes de la primera elección con valor real |

## Objetivo

Operar una red Besu QBFT premium aislada, donde nodos de ISEGO y de la empresa
cliente colaboran sobre WireGuard, con consenso bizantino tolerante, sin
exposición pública de RPC ni P2P, y con procedimientos operativos para alta y
baja de validadores, snapshots y recuperación.

## Topología

### Roles de nodo

| Rol | Quién opera | Función |
|---|---|---|
| Validator-ISEGO | ISEGO | Participa en QBFT |
| Validator-Empresa | Cliente | Participa en QBFT |
| Validator-Auditor (opcional) | Auditor independiente | Participa en QBFT, da garantía de descentralización |
| RPC interno | ISEGO | Sirve a Backend/Relayer; no expuesto |
| Bootnode | ISEGO | Punto de descubrimiento P2P en VPN |

Mínimo: 4 validadores para tolerancia a 1 byzantine (3F+1). Recomendado: 5–7 para
F=1–2 con holgura.

### Red

- Mesh WireGuard entre todos los nodos. CIDR privado (`10.20.0.0/24` ejemplo).
- Besu P2P (`30303` por defecto) escucha **solo** en la IP WireGuard.
- Besu RPC HTTP/WS escucha **solo** en loopback o IP WireGuard restringida a
  hosts internos.
- Firewall del host: deny-all menos `51820/udp` (WG) y, si aplica, `22/tcp`
  hardenizado.
- DNS interno opcional (split-horizon) para resolver `validator-1.vpn.<root>` etc.

### Relación con plano público (P04)

- Internet no toca Besu en ningún sentido. El proxy público sirve Frontend,
  Backend, CA, Relayer, TrusteeRouter — todos consumiendo Besu por la VPN.

## Génesis y consenso

- Algoritmo: QBFT (Istanbul BFT v2 / IBFT2 según versión Besu).
- `extraData` con la lista inicial de validadores firmada y reproducible.
- `chainId` único por entorno (dev / staging / production-cliente).
- `gasLimit` y `blockTime` calibrados (e.g. 2s blockTime, gas suficiente para el
  pico esperado de votos).
- Génesis y `extraData` versionados en repo (`Blockchain/genesis/<env>.json`)
  y firmados con `bundle-signing` (P12).

## Alta y baja de validadores

- Operación QBFT: `qbft_proposeValidatorVote` o el RPC equivalente.
- Procedimiento documentado en `docs/runbooks/validator-add.md` y `validator-remove.md`:
  1. Acuerdo entre validadores (quorum).
  2. Cada validador emite voto.
  3. Verificación on-chain del cambio.
  4. Audit log y comunicación.
- Eliminación de un validador comprometido: prioridad operativa máxima; runbook
  ejecutable en < 1 h.

## Hosting de claves de validador

- Clave del validador en `Blockchain/data/key` con permisos `0600` y propietario
  del usuario de servicio.
- En producción: keystore cifrado o HSM si está disponible.
- Backups de claves: solo bajo custodia explícita; si se pierde, baja del
  validador y alta de uno nuevo.

## Snapshots y poda

- Configuración de Besu con `--data-storage-format=BONSAI` y poda activada.
- Snapshot periódico de `Blockchain/data` para acelerar nuevas altas.
- Backup del datadir según P07 (no es estrictamente necesario para integridad
  porque la chain es replicable, pero acelera recuperación).

## Observabilidad

- Métricas Besu (`/metrics`) expuestas solo en VPN; recolección por Prometheus
  interno.
- Métricas mínimas (P06): peer count, last block, sync status, queue size.
- Logs Besu en JSON, recolectados por el agente del host.

## WireGuard

- Configuración generada por scripts en `DevOps/Blockchain-VPN/wireguard/`.
- Claves privadas WG en `0600` por host; públicas distribuidas vía repo o
  config bundle firmado.
- Rotación de claves WG: anual o ante alta/baja de host. Procedimiento documentado.
- `PersistentKeepalive` ajustado para NAT traversal cuando aplica.

## Despliegue

- Bash en P22.1 / `pti ops besu *` en P22 final orquesta arranque, paro y
  health-check.
- Modo `production-isego` y `external-operator` cubren respectivamente nodo
  ISEGO y nodo cliente.

## Estado final esperado

- ≥ 4 validadores QBFT operativos en VPN, con auditor opcional.
- Cero exposición pública de RPC/P2P; verificado por scan externo programado
  (P04).
- Runbooks de alta/baja de validador y rotación WG ejecutables y testeados en
  staging.
- Métricas Besu integradas en dashboards (P06).
- Documento `docs/network.md` con topología, direccionamiento, contactos y
  procedimientos.

## Riesgos

- **Pérdida de quorum por caída simultánea de validadores**: monitorización
  + diversidad geográfica de los hosts.
- **Validador honesto fuera por NAT mal configurado**: probar conectividad WG
  obligatoria antes de añadir a validators set.
- **Compromiso de la clave de un validador**: baja inmediata + alta de
  reemplazo; procedimiento ensayado.

## Fuera de alcance

- Despliegue de la blockchain en k8s: `P18-K8S-FUTURE`.
- Multi-región / cross-cloud HA: futuro.
- Distribución de imágenes de Besu firmadas: `P15-RELEASE-SUPPLY-CHAIN`.

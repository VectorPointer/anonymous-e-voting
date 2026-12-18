# P17-CLIENT-KIT-EXTERNAL — Kit firmado para operador externo y auditor

| Campo | Valor |
|---|---|
| Tipo | Distribución / operación cliente / auditoría |
| Alcance | Empresa cliente (validador + trustee), auditor independiente |
| Estado | Final |
| Prioridad | P0 antes de la primera elección con un cliente real |

## Objetivo

Entregar al operador externo (empresa cliente) y al auditor un paquete
autónomo, firmado y reproducible, que les permita ejecutar su rol sin acceder al
sistema de ISEGO ni depender de instrucciones ad hoc.

## Audiencias y roles

| Audiencia | Rol técnico |
|---|---|
| Empresa cliente | Operar 1 nodo Besu validator + 1 trustee + endpoints de su propio frontend si aplica |
| Auditor independiente | Verificar bundles, audit log, snapshots, tally, releases |
| ISEGO | Distribuir y mantener el kit |

## Contenido del kit (operador externo)

```
pti-client-kit-<version>/
  README.md                          # bienvenida, contactos, hash del bundle
  CHANGELOG.md
  bin/
    pti                              # CLI firmado
  scripts/
    install.sh                       # firmado
    start-validator.sh
    stop-validator.sh
    health-check.sh
    rotate-wg.sh
    backup-trustee-data.sh
  config/
    sample.config.yaml               # P02-shaped, modo external-operator
    .env.template
  wireguard/
    company.conf.template
  docs/
    install.md
    runbooks/                        # subset de P16/external/
    troubleshooting.md
    privacy-and-data.md              # qué se procesa en el host del cliente
  manifest.json                      # archivos + hashes
  manifest.json.sig                  # firma bundle-signing
```

## Contenido del kit (auditor)

```
pti-audit-kit-<version>/
  README.md
  bin/
    pti                              # mismo binario, scope de uso distinto
  docs/
    runbooks/                        # subset auditor de P16
    verification-guide.md
    threat-model.md
  reference-bundles/                 # bundles de prueba para sanity check
  manifest.json
  manifest.json.sig
```

## Modo `external-operator`

P02 define este modo. El kit configura por defecto:

- Sin acceso al plano interno de ISEGO.
- Endpoints de Backend/CA solo como cliente (consumo) cuando aplique.
- Su propio Postgres local solo si su rol lo requiere (caso trustee).
- Audit log local, propio, con sink al repositorio off-site del cliente.

## Verificación al instalar

`install.sh` ejecuta:

1. Verifica firma de `manifest.json` con clave pública root distribuida fuera de
   banda (al firmar contrato, e impresa en `README.md`).
2. Verifica hash de cada archivo listado.
3. Verifica que el `pti` binario está firmado y la firma es válida.
4. Aborta si cualquier paso falla.

Usuario operador no necesita confiar en el canal de transporte: la verificación
solo necesita la clave pública root entregada al firmar contrato.

## Operaciones cubiertas

### Operador externo

- Arrancar/parar nodo Besu validator (`start-validator.sh`).
- Health check (`health-check.sh`): peers, last block, sync, RPC interno OK.
- Backup local de `Trustees/data/` con cifrado por passphrase del operador.
- Rotar peers WireGuard cuando ISEGO publique config nueva firmada.
- Reportar incidente: `pti ops report-incident` genera bundle con logs locales
  redactados, lo firma con `kid` del cliente y lo entrega.

### Auditor

- `pti audit verify-bundle <file>`
- `pti audit verify-trail <dir>`
- `pti audit verify-snapshot <bundle>`
- `pti audit verify-tally <bundle>`
- `pti audit verify-release <artifact>`
- Sin escritura sobre el sistema productivo.

## Distribución

- Canal: GitHub Releases del repo cliente (privado por contrato) o portal de
  ISEGO autenticado.
- Hash del kit publicado además en el contrato firmado con el cliente y/o por
  email firmado.
- Mirror público read-only del audit kit (cualquiera puede descargar y verificar
  un bundle público).

## Soporte y actualizaciones

- Versionado semver del kit.
- Notificación al cliente con cada release; cambios incompatibles con periodo
  de gracia y plan de migración (sin SQL migrations — config y procedimientos).
- ISEGO mantiene matriz de versiones por cliente.

## Datos en el host del cliente

`privacy-and-data.md` documenta:

- Qué datos se persisten localmente (shares de DKG, datadir Besu, logs).
- Cómo se cifran y dónde residen.
- Qué se envía a ISEGO (votos cifrados ya públicos en chain; nada PII).
- Qué se envía al canal de soporte (logs redactados; nunca claves ni shares).

## Estado final esperado

- Kit operador y kit auditor publicados, firmados y reproducibles.
- `install.sh` verifica firmas antes de hacer nada.
- Documentación completa con runbooks específicos por rol.
- Caso real probado: operador externo arranca su validator desde cero siguiendo
  solo el README.

## Riesgos

- **Kit firmado con clave comprometida**: rotación de root + reemisión + nota
  firmada con la nueva clave en canal acordado por contrato.
- **Operador ejecuta script no firmado**: política contractual + verificación
  por defecto en `install.sh`.
- **Versiones diverge entre clientes**: matriz de versiones + recordatorio
  automático de upgrade.

## Fuera de alcance

- Empaquetado interno y firma del kit: `P15-RELEASE-SUPPLY-CHAIN`.
- Procedimientos del operador en sí: `P16-OPS-RUNBOOKS`.
- Mecánica del DKG y MPC: `P09`, `P10`.

# P04-INTERNET-SECURITY — TLS, dominio, secretos y superficies de red

| Campo | Valor |
|---|---|
| Tipo | Despliegue / seguridad |
| Alcance | Frontera pública del sistema, terminación TLS, secretos, gestión de superficies |
| Estado | Final |
| Prioridad | P0 — gate para deploy en internet |

## Objetivo

Definir la frontera pública del sistema cuando opera en internet:

- Una sola entrada TLS pública por servicio.
- Sin Besu RPC ni Besu P2P expuestos a internet.
- Sin endpoints internos servidos desde la IP pública.
- Secretos productivos fuera del repo y fuera de logs.
- Renovación, rotación y monitorización del estado TLS sin intervención manual.

## Mapa de superficies públicas

| Origen externo | Destino interno | Puerto público | Protocolo |
|---|---|---|---|
| Browser (votante, admin, auditor) | Frontend (SPA) | 443 | HTTPS |
| Browser | Backend public API | 443 | HTTPS |
| Browser | CA public API | 443 | HTTPS |
| Browser → trustees / votante | Relayer public API | 443 | HTTPS |
| Browser → trustees externos | TrusteeRouter público | 443 | HTTPS + WSS |
| WireGuard (peers entre orgs) | WireGuard de cada host | 51820 | UDP |

Todo lo demás está prohibido fuera de internet:

- Besu RPC (HTTP `:8545`) y Besu P2P (`:30301-30306`) viven solo en la VPN.
- TrusteeRouter admin (`/admin/...`) escucha solo en loopback o IP WG de ISEGO.
- Postgres, TrusteeRouter relay, métricas, audit sink: todos en la VPN o loopback.

## Dominio y subdominios

Esquema canónico (ejemplo con `<root-domain>`):

| Subdominio | Servicio | Notas |
|---|---|---|
| `app.<root>` | Frontend SPA | Sirve assets estáticos firmados |
| `api.<root>` | Backend público | `/api/...` |
| `ca.<root>` | CA público | `/api/...` |
| `relayer.<root>` | Relayer público | `/api/...` |
| `router.<root>` | TrusteeRouter público | `/...` + WSS |

Reservas:
- `<root>` raíz: web institucional. Nunca sirve API.
- `*.internal.<root>`: prohibido en DNS público; usar split-horizon o solo VPN.

## Terminación TLS

### Reverse proxy

Una sola pieza por host expone los servicios públicos. Caddy o nginx, ambos con
configuración mínima:

- HTTP/2 obligatorio.
- HTTP/3 (QUIC) recomendado.
- Redirección 301 de `http://` a `https://`.
- HSTS con `max-age >= 15552000`, `includeSubDomains`, `preload`.
- Certificados emitidos por Let's Encrypt o ZeroSSL vía ACME.
- Renovación automática programada con margen >= 30 días antes de expirar.
- Solo TLS 1.3; deshabilitar TLS <= 1.2 salvo decisión explícita del operador.

### Cipher suites

Solo suites AEAD modernas. En TLS 1.3 deja la negociación al stack del proxy.
En 1.2 (si se habilita): solo `ECDHE` con `AES-GCM` o `ChaCha20-Poly1305`.

### Cabeceras de seguridad obligatorias

Aplicadas por el proxy, no por cada servicio:

```
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
Content-Security-Policy: default-src 'self'; script-src 'self'; ...  (tight)
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
```

CSP del Frontend declara orígenes permitidos para scripts (Frontend bundle), WASM
(`'wasm-unsafe-eval'` solo para crypto-core), y conexiones (`api.<root>`,
`ca.<root>`, `relayer.<root>`, `router.<root>`).

## CORS

- Frontend público: solo orígenes `https://app.<root>` y, en dev, `https://localhost:5173`.
- APIs públicas: lista cerrada por servicio. No `*`.
- TrusteeRouter público: solo el origen del Frontend.
- Solo `GET`, `POST`, `OPTIONS` salvo necesidad explícita; cabeceras permitidas
  enumeradas, sin `*`.

## Rate limiting y protección de abuso

- Rate limit en proxy y en cada servicio (defensa en profundidad).
- Límite por IP por endpoint: ver `P05-AUTH-IDENTITY-HARDENING` para los valores.
- Body size limit por endpoint (10 KB en endpoints de identity, mayor en upload de
  censo).
- Slowloris y header flood mitigados a nivel de proxy.

## Gestión de secretos

- **Repo**: cero secretos. `.env` en `.gitignore`. CI verifica con `git secrets` y
  un check propio de patrones (`*KEY`, `*TOKEN`, ...).
- **Producción**: secretos en archivos `0600` propiedad del usuario que ejecuta el
  servicio, con rutas explícitas (`BACKEND_ENV_FILE`, `TRUSTEE_ROUTER_ENV_FILE`).
  En despliegue k8s (P18), Secrets nativos o External Secrets Operator + Vault.
- **Rotación**: cada secreto declara periodo y ventana. Auth interna (P03), claves
  de firma del producto (P12), y secretos de DB rotan por separado.
- **No imprimir secretos**: redacción centralizada en logger; CI con un test que
  intenta serializar un objeto con `password` y verifica que sale como `<redacted>`.

## Renovación, alertas y observabilidad

- Monitorización del certificado: alerta a `T - 14 días`.
- Alerta si TLS handshake falla > 1% en 5 min.
- Alerta si rate limit dispara > X req/min sostenidos.
- Alerta si scan de un puerto interno acepta tráfico desde IP no de la VPN.

## Hardening de host

- Firewall por defecto deny-all. Solo abre 80/443/51820.
- SSH: puerto no estándar opcional; obligatorio key-only, deshabilitado password,
  deshabilitado root login. Fail2ban o equivalente.
- Auto-updates de seguridad activados (`unattended-upgrades`).
- Kernel reciente; `sysctl` endurecido (`net.ipv4.tcp_syncookies=1`,
  `kernel.kptr_restrict=2`, `net.ipv4.conf.all.rp_filter=1`).
- Servicios productivos no corren como root. Cada servicio tiene su usuario sin shell.

## Estado final esperado

- Test de scan externo: 80 redirige a 443; 443 sirve solo el subdominio correcto;
  todos los demás puertos cerrados.
- Auditoría de cabeceras (`securityheaders.com` o equivalente local) en CI con
  threshold mínimo.
- Renovación automática TLS sin intervención humana; alerta si falla.
- CI rechaza commits que añadan endpoints públicos sin CORS y sin rate limit
  declarados (test programático).
- Runbook de incidentes (`P07-INCIDENT-RECOVERY`) cubre revocación y rotación de
  certificados.

## Riesgos

- **Bypass del proxy**: el servicio escucha también en el puerto público por error.
  Mitigación: cada servicio enlaza explícitamente la interfaz interna; test de
  arranque rechaza `0.0.0.0` en modo `production-isego` para puertos no marcados
  como públicos.
- **CSP demasiado permisiva**: dev y prod comparten config. Mitigación: dos perfiles
  generados por el config schema (P02); CI bloquea cambios laxos en prod.
- **Pérdida de control de DNS**: registrar candados de transferencia en el registrar.
  Documentar quién tiene cuentas privilegiadas.

## Fuera de alcance

- mTLS interno y scopes: ver `P03-INTERNAL-API`.
- Auth de usuarios: ver `P05-AUTH-IDENTITY-HARDENING`.
- Firma de bundles y artefactos: ver `P12-SIGNED-ARTIFACT-CHAIN`.
- Backups y disaster recovery: ver `P07-INCIDENT-RECOVERY`.

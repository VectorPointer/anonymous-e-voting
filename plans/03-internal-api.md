# P03-INTERNAL-API — Separación de API pública e interna

| Campo | Valor |
|---|---|
| Tipo | Arquitectura / seguridad / contratos servicio-a-servicio |
| Alcance | Backend, Relayer, TrusteeRouter, CA, Shared |
| Estado | Final |
| Prioridad | P0 antes de cualquier despliegue real |

## Objetivo

Separar la API pública del browser de la API servicio-a-servicio en superficies
distintas, con autenticación, autorización y contratos diferentes, de forma que:

- Los servicios internos no comparten origen, puerto ni ruta con tráfico de browser.
- Añadir un consumidor interno no requiere tocar middlewares de auth pública.
- Un atacante que comprometa un endpoint público no obtiene escalada al plano interno.

## Modelo

Cada servicio expone dos planos disjuntos:

| Plano | Uso | Auth | Listener bind | TLS |
|---|---|---|---|---|
| Public | Browser, votantes, admins | Sesión + JWT (P05) | `0.0.0.0` (detrás de TLS proxy) | Obligatorio externo |
| Internal | Otros servicios (Relayer, Trustees, CA, ...) | mTLS o token con `kid` rotable | Loopback o subred privada (VPN/k8s) | Obligatorio extremo a extremo |

### Puertos y rutas

Cada servicio tiene dos `app` Express (o Fastify) montados en puertos distintos:

```
Backend          public:  3000 (/api/...)         internal: 3100 (/internal/v1/...)
CA               public:  4000 (/api/...)         internal: 4100 (/internal/v1/...)
Relayer          public:  4001 (/api/...)         internal: 4101 (/internal/v1/...)
TrusteeRouter    public:  5001 (/api/...)         internal: 5101 (/internal/v1/...)
```

El listener interno **nunca** está en `0.0.0.0` en producción. Se enlaza a la IP
WireGuard del host o a un Service de cluster privado.

## Autenticación interna

### Modo 1 — mTLS (preferido en producción)

- Cada servicio tiene su par de certificados emitidos por una CA interna (no la CA
  de censo; una CA de PKI de servicios).
- Los servicios cliente/servidor verifican el peer y la subject CN debe coincidir con
  un servicio autorizado en una whitelist por endpoint.
- Rotación de certificados: trabajo programado, ventana de gracia con dos certs activos.

### Modo 2 — Bearer scoped tokens (transición o entornos sin PKI)

- Token con `kid` (key id), audience por endpoint, scope explícito.
- Validación HMAC con clave por servicio resolvida por `kid`.
- Header obligatorio: `X-Caller-Service: <nombre>`.
- Rotación: keyset JSON en config. Aceptar dos `kid` simultáneos durante la rotación.

## Autorización

- Cada endpoint interno declara su scope requerido (`elections.read`, `elections.write`,
  `tally.import`, `relayer.register-chain`).
- `Shared/src/internal-api/scopes.ts` enumera todos los scopes.
- El middleware rechaza si `scope` del token no incluye el scope del endpoint.
- Audit log siempre incluye `caller`, `scope`, `endpoint`, `result`.

## Contratos compartidos

Todos los DTOs internos viven en `Shared/src/internal-api/<service>/<endpoint>.ts`:

```ts
export const ImportDkgArtifactRequest = z.object({
  portalElectionId: PortalElectionId,
  artifactHash: z.string().regex(/^[0-9a-f]{64}$/),
  trusteesConfig: z.object({...}).strict(),
  // ...
}).strict();
```

Cliente y servidor importan el schema; nadie lo redefine.

## Migración de endpoints existentes

Ejemplos del repo actual:

- `POST /api/elections/:id/import-dkg-artifact` → mover a `internal:/v1/elections/:portalElectionId/import-dkg-artifact` con scope `tally.import`.
- `GET /api/elections/:id/state` (con `INTERNAL_API_KEY` bearer) → mover a `internal:/v1/elections/:portalElectionId/state` con scope `elections.read.internal`.
- Endpoints que solo consume el browser permanecen en `public`.

## Estado final esperado

- Cero endpoints internos accesibles desde la red pública.
- `INTERNAL_API_KEY` global eliminada; sustituida por keyset con `kid` y scopes.
- Test de contrato verifica que cada endpoint interno declara scope.
- Test de penetración mínimo: scan del puerto público no debe exponer rutas
  `/internal/`; scan del puerto interno requiere mTLS o token válido.
- Audit log incluye `caller`, `scope` y `endpoint` para cada llamada interna.
- Los DTOs internos están versionados (`/internal/v1/`); cualquier cambio incompatible
  exige `/internal/v2/` y un periodo de doble servicio.

## Riesgos

- **Escalada accidental**: un endpoint público acepta token interno por accidente.
  Mitigación: middleware de scope rechaza tokens internos en handlers públicos
  (separación física del plano).
- **Rotación de claves rompe servicios**: keyset siempre acepta `kid` actual y previo
  durante la ventana de rotación; alarma si se queda solo uno.
- **Drift entre Shared y servidor**: test de contrato en CI compila ambos lados.

## Fuera de alcance

- Auth de usuarios y sesiones de browser: ver `P05-AUTH-IDENTITY-HARDENING`.
- TLS público: ver `P04-INTERNET-SECURITY`.
- Gestión de claves de firma del producto (CA, bundles, recibos): ver `P12-SIGNED-ARTIFACT-CHAIN`.

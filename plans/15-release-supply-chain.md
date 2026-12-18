# P15-RELEASE-SUPPLY-CHAIN — Releases firmados, SBOM y gates en CI

| Campo | Valor |
|---|---|
| Tipo | Build / seguridad / cumplimiento |
| Alcance | Todos los servicios, contratos, scripts cliente, CI/CD |
| Estado | Final |
| Prioridad | P0 antes de instalar el sistema fuera del laptop de un developer |

## Objetivo

Cualquier binario, imagen, script o contrato que entra en producción es trazable
a un commit firmado, construido por un pipeline reproducible, con SBOM publicada
y firma verificable por el operador antes de ejecutar.

## Inventario de artefactos

| Artefacto | Origen | Firma | Distribución |
|---|---|---|---|
| Imagen Docker Backend | CI build | cosign keyless o keyset bundle (P12) | Registro privado + mirror público read-only |
| Imagen Docker CA | CI build | cosign | Registro privado |
| Imagen Docker Relayer | CI build | cosign | Registro privado |
| Imagen Docker TrusteeRouter | CI build | cosign | Registro privado |
| Imagen Frontend (assets) | CI build | sig sobre `bundle.json` con bundle-signing | CDN + repo público |
| Binarios `pti` CLI | CI build | sig Ed25519 | GitHub Releases del repo |
| Contratos `BallotBox`/`ElectionAnchor`/`TallyAnchor`/`BallotVerifier` | Hardhat build | hash en commit + on-chain anchoring | Anclados on-chain |
| Kit `external-operator` (P17) | CI build | bundle-signing | GitHub Releases o portal cliente |
| Genesis Besu | CI build | bundle-signing | Repo + bundle por entorno |

## Pipeline

### Build

- Ejecución en runners con OIDC (e.g. GitHub Actions con `id-token: write`).
- Imágenes con base mínima (distroless o `alpine` controlado) y user no-root.
- Builds reproducibles donde aplique (Node con `npm ci --omit=dev`,
  `package-lock.json` versionado).

### SBOM

- `syft` o `cyclonedx` produce SBOM por imagen y por bundle.
- Publicación junto al artefacto, firmada.
- CI ejecuta `grype` (o equivalente) y bloquea si:
  - Hay vulnerabilidad `CRITICAL`.
  - Hay `HIGH` sin justificación documentada.

### Firma

- `cosign sign --key` con clave de pipeline custodiada en KMS o secret manager.
- Para artefactos de protocolo, firma adicional con `bundle-signing` (P12) tras
  revisión humana en releases tagged.

### Verificación en consumo

- Cada `pti` o script de despliegue verifica firma antes de cargar artefacto.
- En cluster (P18): policy `cosign-policy-controller` o equivalente bloquea pulls
  no firmados.

## Trazabilidad commit → artefacto

- Cada artefacto incluye etiquetas/labels:
  - `org.opencontainers.image.revision` = commit SHA.
  - `org.opencontainers.image.source` = URL repo.
  - `pti.build.id` = id de pipeline.
- SBOM lista paquetes con hash.
- `pti audit verify-release <artifact>` reporta SBOM, firmas y commit.

## Commits firmados

- `main` y `release/*` exigen firma (Sigstore o GPG).
- CI bloquea PR sin firma o con commits no firmados.
- Política documentada en `docs/contributing.md`.

## Gates de CI obligatorios

1. Lint + typecheck por paquete.
2. Test unitario por paquete.
3. Test de integración E2E (al menos contra dev-local).
4. Build reproducible.
5. SBOM + scan vulns con thresholds.
6. Firma de artefactos.
7. Verificación de firmas (paranoia: re-pull y re-verify).
8. Tests de seguridad: ZAP baseline, secret scan, dependency review.
9. Verificación de CHANGELOG y bumps de versión semver.

Un PR no entra a `main` si falla cualquiera. Releases solo desde `main` con tag
firmado.

## Distribución

- Registro privado (e.g. GHCR privado o Harbor self-hosted) para imágenes.
- Mirror público read-only del verificador y del frontend para que cualquiera
  pueda reproducir la verificación de un bundle (P12).
- GitHub Releases para `pti` CLI y kits cliente.

## Versiones

- Versionado semver por paquete monorepo.
- Cambios incompatibles documentados en CHANGELOG con migration notes (sin
  migrations SQL — ver memory: schema fresco; nos referimos a notas operativas).
- Compatibilidad de bundle marcada con `bundle.version`.

## Estado final esperado

- 100% de artefactos productivos firmados y con SBOM publicada.
- CI bloquea releases sin firma o con vulns críticas.
- `pti audit verify-release` operativa.
- Documento `docs/release-process.md` y plantilla de release.
- Auditor externo puede reproducir un release desde commit hasta artefacto.

## Riesgos

- **Compromiso del runner de CI**: minimizar permisos del token, usar OIDC con
  audiencia restringida; segregación de claves de firma de release fuera del
  runner cuando sea posible.
- **Dependencias sin upstream firmado**: pinning por hash + revisión periódica.
- **Drift entre repo y registro**: jobs cron verifican que cada tag tenga
  artefactos firmados publicados.

## Fuera de alcance

- Despliegue automático en cluster: `P18-K8S-FUTURE`.
- Anclaje on-chain de hashes de bundle: `P12-SIGNED-ARTIFACT-CHAIN`.
- Distribución del kit cliente paso a paso: `P17-CLIENT-KIT-EXTERNAL`.

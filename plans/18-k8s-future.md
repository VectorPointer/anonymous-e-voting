# P18-K8S-FUTURE — Despliegue en Kubernetes (post-demo)

| Campo | Valor |
|---|---|
| Tipo | Infraestructura / despliegue / escalado |
| Alcance | Backend, CA, Relayer, TrusteeRouter, Frontend, observabilidad |
| Estado | Final (objetivo a habilitar tras MVP estable) |
| Prioridad | P2 — solo cuando el modo bare-metal/VM sea estable y reproducible |

## Objetivo

Migrar el despliegue desde scripts directos sobre VM a un cluster k8s gestionado
de forma declarativa, manteniendo todas las garantías de los planes anteriores
(separación de planos P03, frontera pública P04, audit/observabilidad P06,
release supply chain P15) y sin reabrir vulnerabilidades cerradas.

## Precondiciones

- P01–P17 implementados y estables en al menos un cliente real con bare-metal.
- Equipo capaz de operar k8s (no solo de instalarlo).
- Coste justificado por escala: > 1 cliente productivo simultáneo o > N elecciones
  paralelas.

## Arquitectura objetivo

### Cluster

- Cluster gestionado o self-hosted con CNI moderno (Cilium recomendado por
  capacidades de network policy y observabilidad).
- Multi-tenant por cliente vía `Namespace` + `NetworkPolicy` deny-all por defecto
  + `ResourceQuota`.
- Nodos etiquetados por rol (`role=app`, `role=blockchain-edge` para hosts en VPN).

### Componentes por cliente

```
namespace: <cliente>
  Deployment: backend  (replicas: 2, podAntiAffinity por nodo)
  Deployment: ca       (replicas: 2)
  Deployment: relayer  (replicas: 1, leader-elect, cola Postgres es la fuente)
  Deployment: trustee-router (replicas: 1)
  Deployment: frontend (replicas: 2, served by Ingress)
  StatefulSet: postgres-backend
  StatefulSet: postgres-ca
  StatefulSet: postgres-relayer
  Service: ... (ClusterIP por defecto)
  Ingress: app/api/ca/relayer/router (TLS por cert-manager)
  NetworkPolicy: deny-all + allow específico
  Secret: tls-*, db-*, signing-*
```

### Besu

- Besu **no** vive en el mismo cluster en general. Se mantiene en hosts dedicados
  con WireGuard (P14) y los pods del cluster acceden vía VPN al RPC interno.
- Si se decide meter Besu en cluster, requiere análisis aparte (riesgo de
  reorganizaciones por scheduler, persistencia, peers públicos).

## Configuración

- Helm charts versionados en `DevOps/k8s/charts/<service>/` con valores por entorno.
- Valores por entorno en repo cifrado (`SOPS` + `age`).
- ConfigMaps para configuración no secreta validada por el schema P02.
- Secrets nativos o `External Secrets Operator` con Vault/KMS según cliente.

## Frontera pública

- Ingress controller único por cluster con TLS (cert-manager + ACME).
- Reglas P04 reproducidas en `IngressClass` y `Middleware` (Traefik) o
  `HTTPRoute` (Gateway API):
  - HSTS, CSP, security headers.
  - Rate limit por IP/endpoint.
  - Body size limits.
- Plano interno (P03) servido en `ClusterIP` Services + NetworkPolicy
  cliente↔servidor explícita; nunca Ingress.

## Observabilidad

- Prometheus stack en cluster (kube-prometheus-stack).
- Loki para logs operativos (con redacción a la entrada).
- Audit log (P06): sink primario en PVC append-only por namespace + sink
  secundario fuera del cluster.
- Tracing OpenTelemetry collector + backend a definir.

## Backups y DR

- Velero o equivalente para snapshots de namespace.
- Backups de Postgres operados por sidecar (`pgBackRest`/`wal-g`) hacia sink
  off-cluster (P07).
- DR runbooks P07 traducidos a su variante k8s (`docs/runbooks/k8s/`).

## Supply chain

- Solo imágenes firmadas (P15) admitidas vía `cosign-policy-controller`.
- `kyverno` o `OPA Gatekeeper` aplica políticas:
  - No `latest`.
  - No root.
  - No hostNetwork salvo nodos dedicados.
  - Secrets no proyectables como envvars en pods con stdout libre (cumplir
    redacción P06).

## Migración desde bare-metal

1. Replicar P02 schema con modo `production-isego-k8s` (variante de
   `production-isego` con drivers k8s).
2. Levantar cluster paralelo en staging contra los mismos servicios externos
   (Besu, sinks).
3. Migrar tráfico por subdominio gradualmente.
4. Mantener bare-metal como fallback hasta dos elecciones reales en cluster.

## Estado final esperado

- Helm charts versionados y firmados.
- Cluster productivo con 1 cliente operativo reproducido al 100% el modo
  bare-metal previo.
- Políticas de supply chain bloquean despliegues sin firma.
- DR k8s probado.
- Documento `docs/k8s-platform.md` con la arquitectura.

## Riesgos

- **Complejidad sin justificación**: si el cliente es uno solo, k8s añade
  superficie de ataque y operación. Decisión documentada.
- **Diferencias sutiles con bare-metal**: tests de paridad obligatorios.
- **Acceso a Besu por VPN desde pods**: requiere `egress` controlado y nodos
  con WG en el mismo plano de red.

## Fuera de alcance

- Multi-cluster / multi-región: futuro.
- Autoscaling agresivo: la criptografía y la cola Postgres no escalan trivialmente
  horizontal; cualquier autoscaling se diseña por componente.
- Despliegue de Besu en cluster: estudio aparte.

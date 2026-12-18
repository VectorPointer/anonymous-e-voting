# P08-COMPLIANCE-DATA-LIFECYCLE — Cumplimiento, PII y ciclo de vida del dato

| Campo | Valor |
|---|---|
| Tipo | Cumplimiento / privacidad / arquitectura de datos |
| Alcance | Backend, CA, Frontend, audit log, backups |
| Estado | Final |
| Prioridad | P0 antes de operar elecciones reales con datos personales |

## Objetivo

Tratar datos personales con minimización por defecto, fronteras claras entre datos
identificables y datos del protocolo, y un ciclo de vida que permita responder a
solicitudes legales (GDPR/LOPDGDD) sin comprometer la integridad criptográfica de
elecciones pasadas.

## Principios

1. **Minimización**: solo se persiste lo estrictamente necesario para emitir el
   censo, autenticar al votante y producir el recibo.
2. **Separación de planos**: los datos identificables del votante y los datos del
   protocolo (pseudónimo, nullifier, voto cifrado) viven en sistemas distintos y
   no comparten clave joinable post-elección.
3. **Inmutabilidad selectiva**: artefactos del protocolo (snapshot, recibos, audit
   log) son inmutables; los datos identificables son borrables.
4. **Justificación documentada**: cada campo PII tiene base legal, finalidad,
   plazo y proceso de baja.

## Inventario de datos

| Dato | Categoría | Sistema | Base legal | Retención | Borrado |
|---|---|---|---|---|---|
| Email de admin/auditor | Identificativo | Backend | Contrato/legítimo interés | Vida del rol + 1 año | Tras revocar rol |
| Email/identificador del votante en censo | Identificativo | CA | Consentimiento o ley electoral | Hasta `freeze-census` + N días | Tras `freeze-census` borrado del payload, hash residual para anti-doble-uso |
| Código de censo (preimagen) | Credencial | CA | Necesidad contractual | Hasta uso o cierre de votación | Hash con Argon2id; preimagen nunca se persiste |
| Pseudónimo del votante (commitment) | Pseudonimizado | Snapshot público | Necesidad del protocolo | Permanente (artefacto firmado) | No borrable |
| Voto cifrado on-chain | Pseudonimizado | Blockchain | Necesidad del protocolo | Permanente | No borrable |
| Receipt hash | Pseudonimizado | Blockchain + cliente | Necesidad del protocolo | Permanente | No borrable |
| IP del votante | Identificativo (potencial) | Logs operativos | Legítimo interés (seguridad) | 30-90 días | Truncado /24, hash con sal corta |
| Audit log (actor, ip, kid) | Identificativo | Audit sink | Cumplimiento | 7 años | Anonimización del actor tras N años |

## Frontera CA ↔ Backend

- CA es el **único** sistema que conoce la correspondencia entre identidad real y
  pseudónimo.
- Backend opera sobre `portalElectionId` y pseudónimos. No persiste el email del
  votante.
- Tras `freeze-census`, CA conserva solo lo necesario para auditoría legal del
  proceso (lista de identidades habilitadas + Merkle root). Códigos de censo y
  preimágenes se borran.
- Comunicación CA → votante (email con código): mensaje transitorio, no archivado
  en el repositorio del producto.

## Pseudonimización vs anonimización

- El sistema usa **pseudonimización**: existe un mapeo CA-side que enlaza identidad
  real con commitment del votante.
- Tras la elección, ese mapeo se considera dato sujeto a derechos del titular y
  retención mínima.
- La cadena pública (snapshot + votos + tally) es **anonimizable a posteriori**
  borrando el mapeo CA-side: los pseudónimos se vuelven seudoanónimos en el sentido
  fuerte. Esa propiedad se documenta como garantía contractual.

## Ejercicio de derechos (GDPR)

| Derecho | Aplicabilidad | Procedimiento |
|---|---|---|
| Acceso | Sí, en CA | Endpoint admin `pti audit subject-export <id>` con scope dedicado |
| Rectificación | Sí, antes de `freeze-census` | Edición de censo; tras freeze, no procede |
| Borrado | Limitado | Borrar mapeo identidad↔pseudónimo en CA cuando proceda; pseudónimo y voto cifrado permanecen |
| Oposición | Sí | Excluir de futuros censos; no afecta a votos pasados |
| Portabilidad | Limitado | Export del registro de censo del titular |

El derecho al borrado **no** alcanza a los artefactos firmados del protocolo. Esa
limitación se justifica como necesidad de integridad de la elección y se comunica
en la política de privacidad.

## Datos especialmente protegidos

- No se procesan categorías especiales (salud, ideología, orientación). El voto en
  sí podría considerarse opinión política; por ello el voto está cifrado y el
  mapeo identidad↔pseudónimo es separable y borrable.
- Si un cliente requiere voto secreto reforzado, P10-TALLY-CRYPTO garantiza
  que ni ISEGO ni un trustee individual puede descifrar votos individuales.

## Logs y métricas

- IPs en logs operativos: truncar a /24 y hashear con sal de ventana corta (rota
  diariamente). Justificación en `docs/privacy.md`.
- Métricas: agregadas, sin etiquetas que permitan reidentificar a un votante.
- Audit log: contiene identificadores de admin (no votantes salvo en eventos
  derivados de su acción autenticada).

## Encargados de tratamiento

- ISEGO opera la infraestructura como encargada del tratamiento del cliente
  (responsable). Contrato de encargo (DPA) por cliente.
- Subencargados (proveedor de hosting, sink de backups): listados en el DPA con
  cláusulas de transferencia internacional cuando aplique.
- Trustees externos no son encargados: son partes del protocolo. Se documenta su
  rol en el DPA como entidades independientes con su propia obligación.

## Transferencias internacionales

- Sink de backups: si está fuera del EEE, cláusulas tipo + cifrado lado cliente.
- Servicios de email transaccional: configurables por cliente. Default europeo.

## Política de retención automatizada

- Job programado en Backend y CA aplica purgas según tabla:
  - Códigos de censo: tras `freeze-census`.
  - Sesiones expiradas: tras 30 días.
  - Logs operativos: tras 90 días.
  - Backups: tras política definida en P07.
- Ejecución registrada en audit log (`compliance.purge.run`).

## Documentación obligatoria

- `docs/privacy.md`: política interna y pública.
- `docs/dpa-template.md`: plantilla de DPA cliente-ISEGO.
- `docs/data-map.md`: mapa de datos vivo (origen, finalidad, retención).
- `docs/runbooks/subject-rights.md`: cómo responder a una solicitud.

## Estado final esperado

- Inventario de datos completo y revisado por privacidad legal.
- Job de purga ejecutándose y verificado por test.
- `pti audit subject-export` operativo con scope.
- Política pública publicada antes de aceptar primer cliente con votantes reales.
- DPA firmado con cada cliente antes de la primera elección con valor real.

## Riesgos

- **Borrado parcial inconsistente**: dejar identidad en CA pero no en logs.
  Mitigación: el job de purga es transaccional por sujeto y registra qué sistemas
  cubrió.
- **Conflicto entre integridad criptográfica y derecho al borrado**: documentado
  como limitación necesaria; comunicado al titular en la política.
- **Logs con PII por error**: redactor central + tests (P06).

## Fuera de alcance

- Cumplimiento sectorial específico (e.g., elecciones públicas reguladas por ley
  electoral nacional): se trata en el plan de cliente (P20-MODULAR-CUSTOMIZATIONS).
- Cifrado de PII en reposo más allá del cifrado de disco: se considera en función
  del cliente.

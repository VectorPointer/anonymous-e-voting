# P21-FREE-FUTURE — Edición Free compatible con la arquitectura premium

| Campo | Valor |
|---|---|
| Tipo | Producto / arquitectura |
| Alcance | Backend, CA, Frontend, infra compartida |
| Estado | Final (objetivo de evolución) |
| Prioridad | P3 — solo cuando el premium esté estable y rentable |

## Objetivo

Habilitar una edición Free para captación y prueba sin debilitar la arquitectura
premium ni romper aislamientos. La Free se construye encima del modelo de
capabilities (P19) y del modelo multi-tenant ya soportado por el resto de planes;
no introduce código paralelo.

## Principios

1. **Misma base de código**, capabilities reducidas.
2. **Cadena compartida**: tenants Free conviven en una chain QBFT operada por
   ISEGO con validators ISEGO + auditor.
3. **Modelo de confianza degradado y documentado**: sin DKG threshold por
   elección; clave única gestionada con keyset rotable. El votante Free conoce
   y acepta este trade-off al registrarse.
4. **Sin SLA**: best-effort, comunicado claramente.
5. **Aislamiento estricto**: Free nunca puede afectar a Premium.

## Capabilities Free

```yaml
id: free
capabilities:
  election.create: true
  election.deploy.shared-chain: true
  voters.max: 200
  concurrent-elections.max: 1
  tally.transparent-decryption: true     # clave única ISEGO con audit
  audit.full-trail-export: true          # transparencia obligatoria
  branding.custom-domain: false
  branding.custom-theme: false
  integration.sso-oidc: false
  support.sla.next-business-day: false
```

## Cadena compartida Free

- Una chain QBFT separada de Premium, con su propio `chainRef` (P13).
- Validadores: ISEGO + 1 auditor independiente. Mínimo 4.
- Contratos `BallotBox` etc. desplegados por elección como en Premium.
- Anclaje on-chain de bundles igual que Premium (P12).

## Tally en Free

- Sin DKG threshold por elección. Clave de tally gestionada como keyset
  (`tally-signing-free`) rotable y custodiada por ISEGO con audit log
  estricto.
- Documento `docs/free-trust-model.md` explica al usuario:
  - "ISEGO puede técnicamente descifrar votos individuales en Free."
  - "ISEGO se compromete a no hacerlo y publica audit log inmutable."
  - "Para garantía criptográfica fuerte, se requiere Premium."
- Trade-off aceptado al alta del tenant Free (checkbox + audit).

## Datos y privacidad en Free

- Mismas reglas P08 (GDPR, retention).
- Sin custom DPA: condiciones estándar publicadas.
- IP y email del votante: minimización igual que en Premium.

## Aislamiento Free ↔ Premium

- Tenants Free en namespace o conjunto de schemas Postgres separado.
- Cero acceso cruzado. Verificación por test de penetración.
- Recursos límite por tenant Free (ResourceQuota en P18 o cgroups en
  bare-metal).

## Anti-abuso

- Rate limit estricto en alta de tenant.
- Detección de uso comercial encubierto (límites + revisión humana).
- Suspensión por ToS automatizada con audit log y derecho de respuesta.

## Soporte y SLA

- Sin guardia. Issues tratados best-effort en horario laboral.
- Documento explícito en términos de servicio.

## Migración Free → Premium

- Sin reimport. Tenant existente cambia de edición; capabilities se amplían;
  elecciones futuras pueden usar `election.deploy.dedicated-chain`.
- Elecciones pasadas en chain Free permanecen donde están (anchored, firmadas).

## Estado final esperado

- Edición Free implementada como capability set + chain compartida.
- Documento `docs/editions/free.md` con trust model, límites y ToS.
- Tests de aislamiento Free↔Premium pasan.
- Activación tras al menos 6 meses de Premium estable con un cliente real.

## Riesgos

- **Free canibaliza Premium**: límites duros + diferenciación clara en
  garantías de confianza.
- **Free atrae abuso (spam, brigading)**: rate limit + revisión humana + ban.
- **Coste operativo de la chain Free**: dimensionar; suspender la edición si la
  economía no funciona.
- **Confusión sobre el trust model**: comunicación obligatoria al alta y en cada
  elección Free.

## Fuera de alcance

- Modelo de pagos: producto comercial, no técnico.
- Cualquier plan que requiera DKG threshold gratis: contradice el modelo Free
  diseñado y se rechaza por coste y por garantía explícita degradada.

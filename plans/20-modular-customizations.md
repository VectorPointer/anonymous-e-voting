# P20-MODULAR-CUSTOMIZATIONS — Personalizaciones por cliente sin ramas

| Campo | Valor |
|---|---|
| Tipo | Producto / arquitectura |
| Alcance | Backend, CA, Frontend, Shared |
| Estado | Final |
| Prioridad | P1 — antes del segundo cliente |

## Objetivo

Cubrir requisitos específicos de cliente (idioma, normativa local, integraciones,
flujos de validación, branding) sin crear ramas paralelas del repo, sin
duplicar lógica y sin condicionales `if (client === 'X')` esparcidos por el
código.

## Principios

1. **Tronco único**: una sola rama productiva. Forks o branches por cliente no
   son aceptables.
2. **Configuración + plugins**: las diferencias se expresan como config (P02) o
   como módulos cargados explícitamente, no como código condicional.
3. **Cierre por contrato**: cada extensión tiene una interfaz tipada en `Shared/`;
   plugins implementan la interfaz, el core no conoce el plugin.
4. **Nada que rompa garantías**: un plugin no puede saltarse audit log,
   capabilities, ni firmas.

## Tipos de personalización

### Configuración

- Idioma de UI, mensajes legales, política de privacidad por jurisdicción.
- Plantillas de email transaccional.
- Reglas de validación de censo (formato de identificador local).
- Limits específicos (subset de los de P19).

### Plugins

Espacios de extensión definidos:

| Punto | Interfaz | Ejemplo |
|---|---|---|
| `CensusValidator` | `validate(record): ValidationResult` | Validar formato de DNI/NIE/passport por país |
| `IdentityProvider` | `authenticate(req): Identity` | OIDC/SAML del cliente, MFA externo |
| `Notifier` | `notify(event, payload)` | Slack/Teams del cliente para alertas |
| `BrandingTheme` | (set de tokens CSS + assets) | Tema visual y logo del cliente |
| `LegalCopyProvider` | `getCopy(key, locale): string` | Textos legales por jurisdicción |
| `ReportExporter` | `export(election): Stream` | Formato de informe oficial |

Cada plugin vive en `Customizations/<tenant>/<plugin-name>/`, se firma como parte
del bundle del tenant (P12) y se carga por la config del tenant en arranque.

### Branding visual

- Tokens en `Frontend/src/themes/<tenant>.ts` o equivalente, cargados por
  subdomain (capability `branding.custom-domain` y `branding.custom-theme`).
- Sin sobrescritura de comportamiento; solo tokens y assets estáticos.

## Carga de plugins

- Manifest del tenant declara qué plugins activos:

```yaml
tenant: acme
edition: premium
plugins:
  CensusValidator: customizations/acme/census-validator-es
  IdentityProvider: customizations/acme/idp-acme-oidc
  BrandingTheme: customizations/acme/theme-acme
locales:
  default: es
  available: [es, ca, en]
legal:
  privacyPolicy: customizations/acme/privacy.md
```

- Sandbox: plugins corren en el mismo proceso pero su API es estricta; tests
  contractuales obligatorios.
- Cualquier plugin que requiera permisos extra los declara como capability y se
  audita.

## Aislamiento entre clientes

- Plugins de tenant `A` no se cargan para tenant `B`.
- `Customizations/<tenant>/` se firma por cliente; verificación al cargar.
- No se permite acceso cross-tenant de un plugin a datos.

## Política de cambios

- Cambio en interfaz core (en `Shared/`) → versionado semver + nota de migración
  para plugins existentes.
- Cambio en plugin específico de cliente → release del cliente, no del core.
- Tests de regresión por cliente en CI cuando hay plugins activos.

## Estado final esperado

- Catálogo de puntos de extensión documentado en `docs/customizations.md`.
- Repo con `Customizations/` separado por cliente (al menos un cliente real
  con su propio set).
- Tests contractuales que verifican que cada plugin satisface su interfaz.
- CI gate: ningún `if (tenant === ...)` o equivalente fuera del loader de
  plugins (lint regla).
- Cero ramas o forks productivos por cliente.

## Riesgos

- **Plugin malicioso o roto rompe core**: tests contractuales + revisión de PR
  obligatoria + sandbox lógico. En el límite, plugins se marcan como out-of-tree
  y solo se cargan si están firmados por un keyset autorizado.
- **Crecimiento descontrolado de extension points**: nuevos puntos requieren
  justificación y entran como semver-minor del core.
- **Personalización legal incorrecta**: la responsabilidad última de la copia
  legal es del cliente; el plugin lo refleja.

## Fuera de alcance

- Capabilities y ediciones: `P19-EDITIONS-CAPABILITIES`.
- Distribución firmada del bundle del tenant: `P12`, `P15`.
- Personalización del flujo de votación: voto cifrado y bundle son inalterables;
  cualquier "wizard" externo es UI sin tocar protocolo.

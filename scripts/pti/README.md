# pti — CLI operativo

CLI operativo del repo. Nació en `plans/02-config-tooling.md` y ahora concentra
la transición P23 para que los operadores usen `pti` en vez de invocar Bash a
mano.

Cada subcomando es un script `.mjs` autocontenido. Sin compilación, sin
dependencias externas, runtime Node 22+.

## Uso desde el repo

```
npm run pti -- <subcomando> [flags...]
```

Ejemplos:

```
npm run pti -- doctor
npm run pti -- config-init --mode development-local --output .local/dev.env
npm run pti -- config-validate --config .local/dev.env
npm run pti -- config-diff --left a.env --right b.env
npm run pti -- audit-append --file .local/audit.ndjson --command demo --mode development-local --detail note=hola
npm run pti -- audit-show --file .local/audit.ndjson --since 7d
npm run pti -- dev start backend
npm run pti -- ops network wireguard generate --config ./ops/isego.env --out ./wg-configs
```

## Subcomandos

| Comando | Propósito |
|---|---|
| `doctor` | Diagnóstico del entorno: Node, npm, docker, git, layout del workspace. |
| `config-init` | Crea archivo de config a partir de la plantilla del modo. |
| `config-validate` | Valida un archivo contra el schema estricto del modo. Rechaza claves desconocidas y placeholders en producción. |
| `config-diff` | Diff entre dos archivos `.env` con redacción de secretos. |
| `audit-append` | Añade un evento al sink NDJSON con redacción. |
| `audit-show` | Filtra y muestra eventos del sink. |
| `dev` | Supervisor local. Durante P23 delega en `<Modulo>/dev.sh` con `@sh-fallback`. |
| `ops` | Operaciones de blockchain, ceremonias y red. WireGuard ya es nativo; blockchain/ceremonias siguen en `@sh-fallback`. |
| `demo` | Runner de demo localhost. |

## Modos

`development-local`, `ci`, `staging`, `production-isego`, `external-operator`,
`audit`. Schema en `lib/schema.mjs`.

## Códigos de salida

`0` ok · `2` uso · `3` validación · `4` plan rechazado · `5` apply error · `6`
deriva al verificar.

## Diseño

- Cada herramienta es un archivo único, pequeño, sin estado global.
- Lib compartida en `lib/`: `log`, `exit`, `redact`, `env-file`, `schema`.
- `pti.mjs` es solo dispatcher; añadir un comando = nuevo `.mjs` + entrada en
  el dispatcher.
- Sin `commander`, sin `zod`. La validación es manual y enumerada en
  `lib/schema.mjs` para que el conjunto sea inspeccionable en una sola lectura.

## Estado de migración P23

- `pti dev`: superficie creada; todavía delega en `<Modulo>/dev.sh`.
- `pti ops network wireguard`: migración nativa completada.
- `pti ops blockchain` y `pti ops ceremonies`: superficie creada; todavía delegan en scripts legacy con `@sh-fallback`.
- `pti audit verify-package`: pendiente; depende de P12-SIGNED-ARTIFACT-CHAIN.
- Distribución como binario único: futuro.

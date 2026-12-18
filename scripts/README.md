# Scripts

Inventario de scripts de la raiz. La API operativa objetivo es `pti`; los Bash
restantes existen solo por transicion P22/P23 o por ser bootstrap/checks de host.

## Activos

| Archivo | Estado | Motivo |
|---|---|---|
| `setup-workspace.mjs` | Activo | Implementa `npm run setup` en la raiz. |
| `module-setup.mjs` | Activo | Usado por los `package.json` de modulos para `npm run setup`. |
| `node-runtime.mjs` | Activo | Helper compartido por setup para detectar Node/npm compatibles. |
| `tooling-check.sh` | Conservado | Shim de CI/check estatico permitido por P23. |
| `bootstrap-host.sh` | Conservado | Bootstrap opcional de paquetes de SO; exige `--dry-run` o `--yes`. |

## Transicion P23

| Archivo | Estado | Eliminacion |
|---|---|---|
| `dev.sh` | Deprecated, pero vivo | Borrar al cerrar P23 Fase 1, cuando `pti dev` ya no dependa de wrappers Bash y `package.json` deje de invocarlo. |
| `clean-all.sh` | Deprecated, pero vivo | Borrar al cerrar P23 Fase 1, cuando `pti dev clean --yes` tenga implementacion nativa. |
| `populate-env.sh` | Convenencia dev (temporal) | Borrar cuando `pti dev init` provea los ficheros `.env` de forma nativa. Va en contra de la politica P23 de no nuevos scripts Bash operativos; existe solo para acelerar el setup manual mientras no hay alternativa. |
| `pti/ops/blockchain/_dev-prepare-election.sh` | Shim temporal | Borrar al cerrar P23 Fase 3, cuando `pti ops blockchain prepare-election` tenga implementacion nativa para `development-local`. |

## Scripts Legacy Por Modulo

Los `*/setup.sh` de modulos son redundantes con `npm run setup`, que ya delega en
`scripts/setup-workspace.mjs` y `scripts/module-setup.mjs`. Por ejemplo,
`Relayer/setup.sh` instala Node y dependencias de forma local, pero el camino vivo
es `npm --prefix ./Relayer run setup`. Se deben borrar al cerrar P23 Fase 1,
junto con las referencias legacy que todavia los mencionan.

## Regla

No anadir nuevos scripts Bash operativos en `scripts/`. Si una operacion es del
producto, debe entrar en `scripts/pti/` y, a medio plazo, mover la logica a
`Shared/cli` segun P23.

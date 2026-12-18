# P25-CRYPTO-CORE-NPM-PACKAGE — Publicación de `@isego/crypto-core` en npm

| Campo | Valor |
|---|---|
| Tipo | Distribución / open-source / build |
| Alcance | `Circuit-ZK/crypto-core`, `Ceremonies/Trustees`, `Ceremonies`, `Frontend` |
| Estado | Proposed |
| Prioridad | P0 antes de distribuir `Trustees` a un cliente real |

## Objetivo

Publicar el paquete WASM `@isego/crypto-core` en el registro público de npm
para que `Ceremonies/Trustees` sea un paquete standalone instalable sin acceso
al monorepo privado de PTI. Es el prerequisito técnico para que el cliente
ejecute su nodo trustee de forma autónoma y para que el código sea auditable
como open-source.

## Estado actual (punto de partida)

- `crypto-core` existe como workspace local en `Circuit-ZK/crypto-core`.
- Los consumidores lo referencian como `"crypto-core": "0.1.0"` (resolución de
  workspace) o `"crypto-core": "file:../../Circuit-ZK/crypto-core/pkg/node"`.
- `Ceremonies/Trustees/setup.sh` contiene lógica de resolución manual del
  artefacto que desaparece cuando el paquete esté publicado.
- Sin publicación en npm, el cliente no puede hacer `npm install` en `Trustees/`
  de forma autónoma.

## Estado final (Definition of Done)

- `@isego/crypto-core` publicado en npm con acceso público (`--access public`).
- Todos los consumidores del monorepo referencian `"@isego/crypto-core": "^0.x.y"`.
- `Ceremonies/Trustees/package.json` funciona con `npm install` sin workspace.
- `Ceremonies/Trustees/setup.sh` reducido a: `npm install`, crear `.env` si falta,
  `mkdir -p data`.
- El build de `Circuit-ZK/crypto-core` produce `pkg/node/package.json` con
  `"name": "@isego/crypto-core"` de forma reproducible.
- CI publica automáticamente en npm al crear un tag `crypto-core/v*`.
- `Trustees/Dockerfile` usa el paquete publicado (sin copiar `Circuit-ZK`).

---

## Pasos de implementación

### 0. Pre-requisito externo (manual, una sola vez)

1. Crear cuenta en [npmjs.com](https://www.npmjs.com) si no existe.
2. Crear la organización `@isego` en npm (`npm org create isego`).
3. Generar un **Automation token**: `npm token create --type=automation`.
4. Guardar el token en el secret manager / GitHub Secrets como `NPM_TOKEN`.

> Sin este paso, ningún otro puede ejecutarse.

---

### 1. Renombrar el paquete en la fuente

**`Circuit-ZK/crypto-core/package.json`**

```json
{
  "name": "@isego/crypto-core",
  "version": "0.1.0",
  "publishConfig": { "access": "public" },
  ...
}
```

**`Circuit-ZK/crypto-core/package.json` — script `build:node`**

`wasm-pack` genera su propio `pkg/node/package.json` desde `Cargo.toml` e
ignora el `package.json` wrapper. Hay que parchear el output post-build:

```json
"build:node": "wasm-pack build --target nodejs --out-dir pkg/node --no-opt && node scripts/patch-pkg-name.mjs"
```

Crear `Circuit-ZK/crypto-core/scripts/patch-pkg-name.mjs`:

```js
import { readFileSync, writeFileSync } from 'node:fs'
const p = JSON.parse(readFileSync('pkg/node/package.json', 'utf8'))
p.name = '@isego/crypto-core'
p.publishConfig = { access: 'public' }
writeFileSync('pkg/node/package.json', JSON.stringify(p, null, 2) + '\n')
```

---

### 2. Actualizar el workspace root

**`package.json`** — `Circuit-ZK/crypto-core` sale de la lista de workspaces.
Ya no es un paquete local: es una dependencia npm como cualquier otra.

```json
"workspaces": [
  "Backend",
  "Blockchain",
  "Blockchain/Relayer",
  "CA",
  "Ceremonies",
  "Circuit-ZK",
  "Frontend",
  "Shared",
  "Shared/cli",
  "Shared/ui"
]
```

> `Circuit-ZK` permanece como workspace porque contiene otros scripts del
> toolchain (benchmarks, flamegraph). Solo `Circuit-ZK/crypto-core` sale.

---

### 3. Actualizar todos los consumidores

| Archivo | Cambio |
|---|---|
| `Ceremonies/package.json` | `"crypto-core": "0.1.0"` → `"@isego/crypto-core": "^0.1.0"` |
| `Ceremonies/Trustees/package.json` | `"crypto-core": "file:..."` → `"@isego/crypto-core": "^0.1.0"` |
| `Frontend/package.json` | `"crypto-core": "0.1.0"` → `"@isego/crypto-core": "^0.1.0"` |
| `Circuit-ZK/scripts/run-flamegraph-bench.mjs` | Actualizar import si usa el nombre del paquete |

Cualquier import TypeScript del tipo `from 'crypto-core'` pasa a
`from '@isego/crypto-core'`.

---

### 4. Simplificar `Trustees/setup.sh`

Una vez publicado el paquete, toda la lógica de resolución local desaparece:

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "[setup] Installing dependencies..."
npm install --no-audit --no-fund

if [ ! -f .env ]; then
  echo "[setup] Missing .env. Create it from .env.example and fill required values."
else
  echo "[setup] .env already exists, skipping."
fi

mkdir -p data
echo "[setup] Done. Run ./dev.sh to start a local DKG ceremony."
```

---

### 5. Simplificar `Trustees/Dockerfile`

El Dockerfile actual copia `Circuit-ZK/crypto-core/` desde el contexto padre y
lo compila con Rust/wasm-pack. Con el paquete publicado, ese bloque desaparece:

```dockerfile
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit

COPY . .
RUN chmod +x startup.sh dev.sh dkg-bg.sh import-dkg-artifact.sh

EXPOSE 8080
CMD ["./startup.sh"]
```

El contexto Docker pasa de `..` (raíz del monorepo) a `.` (solo `Trustees/`).
Esto hace que el cliente pueda construir la imagen sin acceso al monorepo entero.

---

### 6. Primera publicación (manual)

```bash
cd Circuit-ZK/crypto-core
npm run build:node        # compila WASM + parchea package name
cd pkg/node
npm publish --access public
```

Verificar que aparece en `https://www.npmjs.com/package/@isego/crypto-core`.

---

### 7. CI/CD — publicación automática

GitHub Action en `.github/workflows/publish-crypto-core.yml`:

```yaml
on:
  push:
    tags: ['crypto-core/v*']

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          registry-url: https://registry.npmjs.org
      - name: Install Rust + wasm-pack
        run: |
          curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
          source "$HOME/.cargo/env"
          cargo install wasm-pack
      - run: npm run build:node
        working-directory: Circuit-ZK/crypto-core
      - run: npm publish --access public
        working-directory: Circuit-ZK/crypto-core/pkg/node
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

Para publicar una versión nueva:
1. Actualizar `version` en `Circuit-ZK/crypto-core/package.json`.
2. Reconstruir para que `patch-pkg-name.mjs` propague la versión al output.
3. Crear tag: `git tag crypto-core/v0.2.0 && git push origin crypto-core/v0.2.0`.

---

## Impacto en el setup de desarrollo local

Durante el desarrollo en el monorepo, los consumidores de `@isego/crypto-core`
hacen `npm install` y descargan la versión publicada de npm. Para trabajar con
cambios locales no publicados se usa `npm link`:

```bash
# Terminal 1 — exponer el build local
cd Circuit-ZK/crypto-core && npm run build:node && cd pkg/node && npm link

# Terminal 2 — usar el build local en Trustees
cd Ceremonies/Trustees && npm link @isego/crypto-core
```

---

## Relación con otros planes

- **P15-RELEASE-SUPPLY-CHAIN**: el paquete npm debería incluirse en el inventario
  de artefactos firmados. Considerar añadir `provenance: true` al publish
  (`npm publish --provenance`) para generar un SBOM con origen de commit.
- **P17-CLIENT-KIT-EXTERNAL**: una vez publicado `@isego/crypto-core`, `Trustees`
  puede distribuirse como un directorio standalone, prerequisito del kit externo.

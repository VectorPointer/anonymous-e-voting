# @isego/ui

Paquete de componentes compartidos entre las webs de ISEGO (Frontend, Auditor Explorer).

## Porque existe

Antes de que existiera `Shared/ui`, la web del auditor reachaba directamente a
`../Frontend/src/components/...` via `tsconfig.paths` + `vite alias`. Eso acopla
dos apps por rutas de disco: si Frontend refactoriza un componente, la web del
auditor se rompe en silencio. No es portable y mezcla responsabilidades.

## Como se consume

Tanto Frontend como Auditor Explorer declaran:

- `tsconfig.app.json`:
  ```json
  "paths": { "@isego/ui": ["../Shared/ui/src/index.ts"] }
  ```
- `vite.config.ts`:
  ```ts
  alias: { '@isego/ui': path.resolve(__dirname, '../Shared/ui/src') }
  ```

Luego se importa:

```ts
import { Button, Alert, PageLayout, Section, InfoCard, BrandMark, Spinner, Input, Textarea } from '@isego/ui'
```

## Que hay aqui

Componentes **puramente presentacionales** (UI). Nada de data fetching, auth,
ni dependencias de contexto especifico de una app. Si un componente necesita
saber quien es el usuario, no pertenece aqui.

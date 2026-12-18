# @pti/cli

Typed core of the `pti` operational CLI. The bash scripts under `DevOps/`
are being lifted into this package, one domain at a time, per P23.

## Layout

```
src/
  core/         pure types and domain-free utilities (mode, errors, plan, audit, env-file)
  ports/        interfaces that domain code depends on (DIP)
  adapters/     Node implementations of the ports
  runtime/      command lifecycle: parse → load config → plan → confirm → apply → audit
  domain/       use cases. One sub-folder per `pti ops <namespace>`
                  wireguard/   generate mesh configs (fully ported)
                  blockchain/  (TODO — currently @sh-fallback)
                  ceremonies/  (TODO — currently @sh-fallback)
```

## Authoring a new `pti ops` command

1. Add a use case under `src/domain/<namespace>/`. Keep it pure: depend only on
   ports (`FileSystem`, `ProcessRunner`, `Clock`, `Logger`).
2. Wire it from a leaf entry point under `scripts/pti/ops/<namespace>/<action>.mjs`:

```js
#!/usr/bin/env node
import { runOp, basePlanSteps } from '../../../../Shared/cli/src/runtime/index.ts'
import { generateMeshConfigs } from '../../../../Shared/cli/src/domain/wireguard/index.ts'

await runOp({
  command: 'ops network wireguard generate',
  description: '...',
  allowedModes: ['development-local', 'production-isego', 'external-operator'],
  buildPlan: (ctx) => ({
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [...basePlanSteps(ctx), { description: 'render mesh configs' }],
  }),
  apply: async (ctx) => {
    const artifacts = generateMeshConfigs(ctx.fs, /* … */)
    return { summary: { artifacts: artifacts.length } }
  },
})
```

`runOp` handles `--help`, `--config`, `--dry-run`, `--json`, mode gating,
`--confirm-<resource>` enforcement, the audit log, and exit codes.

## Migration status

| Domain     | Status              | Source                              |
|------------|---------------------|-------------------------------------|
| wireguard  | typed (full)        | `src/domain/wireguard/`             |
| blockchain | `@sh-fallback`      | `scripts/pti/ops/blockchain/*.mjs`  |
| ceremonies | `@sh-fallback`      | `scripts/pti/ops/ceremonies/*.mjs`  |
| dev (services) | wraps `<Module>/dev.sh` | `scripts/pti/dev/index.mjs` |

Each row that says `@sh-fallback` carries a TODO: lift the logic into a
typed module under `src/domain/<…>` and delete the script.

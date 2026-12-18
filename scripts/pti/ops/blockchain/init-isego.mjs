#!/usr/bin/env node
// Renamed to init-network (P24 target API). Use `pti ops blockchain init-network`.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
process.stderr.write('[ERROR] "init-isego" has been renamed to "init-network" (P24). Use: pti ops blockchain init-network\n')
process.exit(2)

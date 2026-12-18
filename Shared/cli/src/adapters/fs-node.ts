import {
  existsSync, readFileSync, writeFileSync, appendFileSync,
  mkdirSync, readdirSync, rmSync,
} from 'node:fs'
import path from 'node:path'
import type { FileSystem } from '../ports/fs.ts'

export const nodeFs: FileSystem = {
  exists(p) { return existsSync(p) },
  readText(p) { return readFileSync(p, 'utf8') },
  writeText(p, c, mode) {
    if (mode !== undefined) writeFileSync(p, c, { mode })
    else writeFileSync(p, c)
  },
  appendText(p, c) { appendFileSync(p, c) },
  ensureDir(p) { mkdirSync(p, { recursive: true }) },
  listDir(p) { return readdirSync(p) },
  removeRecursive(p) { rmSync(p, { recursive: true, force: true }) },
  joinPath(...parts) { return path.join(...parts) },
}

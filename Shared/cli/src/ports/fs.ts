// FileSystem port. Domain code depends on this, never on node:fs.

export interface FileSystem {
  exists(path: string): boolean
  readText(path: string): string
  writeText(path: string, contents: string, mode?: number): void
  appendText(path: string, contents: string): void
  ensureDir(path: string): void
  listDir(path: string): readonly string[]
  removeRecursive(path: string): void
  joinPath(...parts: string[]): string
}

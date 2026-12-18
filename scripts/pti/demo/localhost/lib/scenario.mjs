// Scenario loader and validator. No side effects. Pure functions.

import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

const ALLOWED_FIELDS = new Set(['name', 'mode', 'trustees', 'threshold', 'census', 'vote'])
const ALLOWED_MODES = new Set(['development-local'])

export function scenarioPath(repoRoot, name) {
  return path.join(repoRoot, 'config', 'scenarios', 'localhost', `${name}.json`)
}

export function loadScenario(repoRoot, name) {
  const file = scenarioPath(repoRoot, name)
  if (!existsSync(file)) {
    throw new Error(`scenario not found: ${file}`)
  }
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`scenario JSON parse error: ${e.message}`)
  }
  validateScenario(raw, repoRoot)
  return raw
}

export function validateScenario(s, repoRoot) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    throw new Error('scenario must be a JSON object')
  }
  for (const key of Object.keys(s)) {
    if (!ALLOWED_FIELDS.has(key)) throw new Error(`unknown scenario field: ${key}`)
  }
  if (typeof s.name !== 'string' || !s.name) throw new Error('scenario.name required')
  if (!ALLOWED_MODES.has(s.mode)) throw new Error(`scenario.mode must be development-local`)
  if (!Array.isArray(s.trustees) || s.trustees.length === 0) {
    throw new Error('scenario.trustees must be a non-empty array')
  }
  if (!Number.isInteger(s.threshold) || s.threshold < 1) {
    throw new Error('scenario.threshold must be a positive integer')
  }
  if (s.threshold > s.trustees.length) {
    throw new Error('scenario.threshold cannot exceed trustees.length')
  }
  if (typeof s.census !== 'string' || !s.census) {
    throw new Error('scenario.census path required')
  }
  const censusFull = path.isAbsolute(s.census) ? s.census : path.join(repoRoot, s.census)
  if (!existsSync(censusFull)) {
    throw new Error(`scenario.census file not found: ${censusFull}`)
  }
  if (!s.vote || typeof s.vote !== 'object') throw new Error('scenario.vote required')
  if (typeof s.vote.voter !== 'string' || !s.vote.voter) {
    throw new Error('scenario.vote.voter required')
  }
  if (!Number.isInteger(s.vote.option) || s.vote.option < 0) {
    throw new Error('scenario.vote.option must be a non-negative integer')
  }
}

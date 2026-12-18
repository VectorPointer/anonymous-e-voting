// Small process runner for demo steps. It mirrors child stdout/stderr to the
// operator terminal and to the step log so failed runs are diagnosable later.

import { spawn } from 'node:child_process'

function quoteArg(arg) {
  return /^[A-Za-z0-9_./:=@+-]+$/.test(arg) ? arg : JSON.stringify(arg)
}

export function formatCommand(command, args = []) {
  return [command, ...args].map((part) => quoteArg(String(part))).join(' ')
}

export function runCommand(command, args = [], options = {}) {
  const { cwd, env, log } = options
  log?.info?.(`$ ${formatCommand(command, args)}`)

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['inherit', 'pipe', 'pipe'],
    })

    child.stdout.on('data', (chunk) => {
      process.stdout.write(chunk)
      log?.writeRaw?.(chunk)
    })
    child.stderr.on('data', (chunk) => {
      process.stderr.write(chunk)
      log?.writeRaw?.(chunk)
    })
    child.on('error', reject)
    child.on('close', (status, signal) => resolve({ status, signal }))
  })
}

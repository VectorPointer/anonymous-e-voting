import { ConfigurationMissingError } from '../domain/errors.js'

/**
 * Resolver for relayer-internal secrets (signer keys, future Vault/KMS
 * lookups). Keeping this as an interface lets the registry hold opaque
 * `keyRef` strings (`env:FOO`, `vault:secret/bar`, …) instead of the raw
 * material, and the runtime decides at boot/reload how to materialise
 * them. Critical so we never log or persist the actual key.
 */
export interface SecretResolver {
  resolveSecret(ref: string): Promise<string>
}

export interface EnvSecretResolverDependencies {
  readonly env?: NodeJS.ProcessEnv
}

/**
 * MVP implementation that only supports the `env:VAR_NAME` scheme.
 * Future implementations (`vault:`, `kms:`) plug in by composition; this
 * one stays intentionally narrow so the surface area stays auditable.
 */
export class EnvSecretResolver implements SecretResolver {
  private readonly env: NodeJS.ProcessEnv

  constructor(deps: EnvSecretResolverDependencies = {}) {
    this.env = deps.env ?? process.env
  }

  async resolveSecret(ref: string): Promise<string> {
    const trimmed = typeof ref === 'string' ? ref.trim() : ''
    if (trimmed.length === 0) {
      throw new ConfigurationMissingError('Secret reference must be a non-empty string')
    }

    const colonIndex = trimmed.indexOf(':')
    if (colonIndex <= 0) {
      throw new ConfigurationMissingError(
        `Secret reference '${trimmed}' is missing a scheme (expected 'env:VAR_NAME').`,
      )
    }

    const scheme = trimmed.slice(0, colonIndex)
    const target = trimmed.slice(colonIndex + 1)
    if (scheme !== 'env') {
      throw new ConfigurationMissingError(
        `Secret reference scheme '${scheme}' is not supported. Use 'env:VAR_NAME'.`,
      )
    }

    if (target.length === 0) {
      throw new ConfigurationMissingError(`Secret reference '${trimmed}' has no variable name.`)
    }

    const value = this.env[target]
    if (typeof value !== 'string' || value.length === 0) {
      throw new ConfigurationMissingError(
        `Environment variable '${target}' (referenced by '${trimmed}') is not set.`,
      )
    }
    return value
  }
}

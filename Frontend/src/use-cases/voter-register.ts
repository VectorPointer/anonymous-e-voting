import * as caClient from '../clients/caClient'
import * as electionsClient from '../clients/electionsClient'
import { createRegistration, loadCryptoCoreRuntime } from 'crypto-core/web'
import { saveCommitment, saveIdentity } from '../lib/storage'
import { resolveCryptoCoreArtifacts } from '../lib/publicArtifactUrls'
import { deriveProtocolElectionId } from '../../../Shared/crypto/hex.js'
import type { Result } from '../lib/result'

export interface RegisterVoterInput {
  portalElectionId: string
  user: string
  code: string
  pin: string
}

export interface RegisterVoterOutput {
  commitment: string
}

export async function registerVoter(
  input: RegisterVoterInput,
): Promise<Result<RegisterVoterOutput>> {
  try {
    const accessResult = await caClient.requestRegistrationAccess(input.portalElectionId, input.user.trim(), input.code)
    if (!accessResult.ok) {
      return { ok: false, error: new Error(accessResult.error.message) }
    }

    const bundleResult = await electionsClient.getElectionPublicBundle(input.portalElectionId)
    if (!bundleResult.ok) {
      return { ok: false, error: new Error(bundleResult.error.message) }
    }

    const cryptoRuntime = await loadCryptoCoreRuntime(
      resolveCryptoCoreArtifacts(bundleResult.value.artifactsConfig.cryptoCore),
    )
    const { commitment, sealedIdentity } = createRegistration(cryptoRuntime, {
      protocolElectionId: deriveProtocolElectionId(bundleResult.value.portalElectionId),
      pin: input.pin,
    })

    const registerResult = await caClient.registerCommitment({
      portalElectionId: input.portalElectionId,
      commitment,
      registrationToken: accessResult.value.registrationToken,
    })
    if (!registerResult.ok) {
      return { ok: false, error: new Error(registerResult.error.message) }
    }

    const storeIdentityResult = await saveIdentity(
      input.portalElectionId,
      sealedIdentity,
    )
    if (!storeIdentityResult.ok) {
      return { ok: false, error: new Error('Failed to securely store your protected identity. Please try again.') }
    }

    const storeCommitmentResult = await saveCommitment(input.portalElectionId, commitment)
    if (!storeCommitmentResult.ok) {
      return { ok: false, error: new Error('Failed to persist the public commitment locally.') }
    }

    return {
      ok: true,
      value: { commitment },
    }
  }
  catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error : new Error('Registration failed.'),
    }
  }
}

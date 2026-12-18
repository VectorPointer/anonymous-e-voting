import { createPublicKey, verify as verifyDetached } from 'node:crypto'
import { env } from '../../config/env.js'
import { BadRequestError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { caAdminClientService } from '../ca/ca-admin-client.service.js'
import { caUploadTokenService } from '../ca-upload-token.service.js'
import { loadPrebuiltCryptoCoreNodeModule } from '../crypto/crypto-build.service.js'
import { bytesToFieldHex, flattenFieldHexList } from '../../../../Shared/crypto/hex.js'
import { sha256Hex, stableStringify } from '../../../../Shared/crypto/canonical-json.js'
import { buildFrozenCensusSnapshot } from '../../../../Shared/crypto/protocol.js'

/**
 * CensusFreezeCoordinator — single-responsibility coordinator for the
 * census-freeze handshake with the CA as defined by §3.5 of the canonical
 * protocol spec.
 *
 * Responsibilities (and ONLY these):
 *   1. Issue a short-lived CA upload token for the admin.
 *   2. Call the CA's freeze endpoint.
 *   3. Re-derive the canonical snapshot locally from the commitments the CA
 *      returned and verify its hash against the one the CA reports. This is
 *      what makes the Backend "trust-but-verify" instead of a proxy.
 *   4. If a CA public key is configured, verify the detached Ed25519
 *      signature the CA produced over the canonical snapshot JSON.
 *   5. Derive merkleRoot locally with crypto-core from the same canonical
 *      commitment list (single source of truth — no room for the CA's
 *      ordering to drift from ours).
 *   6. Return the validated freeze artifacts. Persistence and state-machine
 *      transitions are NOT this service's job; the caller owns that.
 *
 * Deliberate non-responsibilities: DB writes, state transitions, role
 * checks. Those belong in ElectionsService so freezing stays composable
 * (e.g. a future batch/reconciliation job can call this coordinator
 * without dragging in state-machine semantics).
 */
export interface FreezeCensusRequest {
  readonly portalElectionId: string
  readonly merkleTreeDepth: number
  readonly adminUserId: string
  readonly adminEmail: string
}

export interface VerifiedCensusFreeze {
  readonly merkleRoot: string
  readonly snapshotHash: string
  readonly snapshotSignature: string
  readonly commitmentCount: number
  readonly canonicalCommitments: string[]
  readonly signatureVerified: boolean
}

export class CensusFreezeCoordinator {
  async freeze(request: FreezeCensusRequest): Promise<VerifiedCensusFreeze> {
    const token = caUploadTokenService.issue(request.portalElectionId, request.adminUserId, request.adminEmail)

    const caResult = await caAdminClientService.freezeElectionCensus(
      request.portalElectionId,
      request.merkleTreeDepth,
      token.accessToken,
    )

    const canonicalSnapshot = buildFrozenCensusSnapshot({
      portalElectionId: request.portalElectionId,
      merkleTreeDepth: request.merkleTreeDepth,
      commitments: caResult.commitments,
    })

    if (canonicalSnapshot.commitmentCount !== caResult.commitmentCount) {
      throw new BadRequestError(
        `CA reported commitmentCount=${caResult.commitmentCount} but the canonical snapshot yields ${canonicalSnapshot.commitmentCount} (duplicates or non-canonical entries)`,
      )
    }

    const canonicalSnapshotJson = stableStringify(canonicalSnapshot)
    const recomputedSnapshotHash = sha256Hex(canonicalSnapshotJson)
    if (recomputedSnapshotHash !== caResult.snapshotHash) {
      throw new BadRequestError(
        `snapshotHash mismatch: CA reported ${caResult.snapshotHash} but the canonical snapshot hashes to ${recomputedSnapshotHash}. The CA is not publishing the census it claims.`,
      )
    }

    const signatureVerified = this.verifySnapshotSignature(canonicalSnapshotJson, caResult.snapshotSignature)

    const cryptoCore = await loadPrebuiltCryptoCoreNodeModule()
    const commitmentsFlat = flattenFieldHexList(canonicalSnapshot.commitments, 'freeze commitments')
    const census = cryptoCore.Census.create(commitmentsFlat)
    let merkleRoot: string
    try {
      merkleRoot = bytesToFieldHex(census.root())
    } finally {
      census.free?.()
    }

    return {
      merkleRoot,
      snapshotHash: caResult.snapshotHash,
      snapshotSignature: caResult.snapshotSignature,
      commitmentCount: canonicalSnapshot.commitmentCount,
      canonicalCommitments: canonicalSnapshot.commitments,
      signatureVerified,
    }
  }

  private verifySnapshotSignature(canonicalSnapshotJson: string, signatureHex: string): boolean {
    const publicKeyPem = env.CA_SIGNING_PUBLIC_KEY?.replace(/\\n/g, '\n')
    if (!publicKeyPem) {
      if (env.CA_SIGNATURE_VERIFICATION === 'strict') {
        throw new BadRequestError(
          'CA_SIGNATURE_VERIFICATION=strict but CA_SIGNING_PUBLIC_KEY is not configured. Cannot verify snapshot provenance.',
        )
      }
      logger.warn(
        'CA_SIGNING_PUBLIC_KEY not configured — storing snapshotSignature without cryptographic verification. This is acceptable in dev but unsafe in production.',
        { where: 'CensusFreezeCoordinator' },
      )
      return false
    }

    const publicKey = createPublicKey(publicKeyPem)
    const normalizedSignature = signatureHex.startsWith('0x') ? signatureHex.slice(2) : signatureHex
    if (!/^[0-9a-fA-F]+$/.test(normalizedSignature) || normalizedSignature.length % 2 !== 0) {
      throw new BadRequestError('CA returned a snapshotSignature that is not valid hex')
    }
    const signatureBytes = Buffer.from(normalizedSignature, 'hex')
    const payload = Buffer.from(canonicalSnapshotJson, 'utf8')

    const ok = verifyDetached(null, payload, publicKey, signatureBytes)
    if (!ok) {
      throw new BadRequestError(
        'CA snapshotSignature did not verify against CA_SIGNING_PUBLIC_KEY. Refusing to anchor an unverified census.',
      )
    }
    return true
  }
}

export const censusFreezeCoordinator = new CensusFreezeCoordinator()

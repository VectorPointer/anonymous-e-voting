import { env } from '../config/env.js'
import { FIXED_MERKLE_TREE_CAPACITY } from '../../../Shared/crypto/protocol.js'
import { BadRequestError } from '../lib/errors.js'
import { caUploadTokenService } from './ca-upload-token.service.js'
import { caAdminClientService } from './ca/ca-admin-client.service.js'
import { electionsService } from './elections.service.js'
import { rolesService } from './roles.service.js'

export class CensusService {
  async uploadElectionCensus(
    portalElectionId: string,
    adminUserId: string,
    adminEmail: string,
    csv: string,
  ) {
    await rolesService.ensureAdminAccess(portalElectionId, adminUserId)
    const election = await electionsService.getById(portalElectionId)

    if (election.state !== 'SETUP') {
      throw new BadRequestError('The census can only be replaced while the election is in SETUP')
    }

    const normalizedCsv = csv.trim()
    if (normalizedCsv.length === 0) {
      throw new BadRequestError('csv is required')
    }

    if (Buffer.byteLength(normalizedCsv, 'utf8') > env.CENSUS_MAX_SIZE_BYTES) {
      throw new BadRequestError(`csv exceeds the maximum allowed size of ${env.CENSUS_MAX_SIZE_BYTES} bytes`)
    }

    const grant = caUploadTokenService.issue(portalElectionId, adminUserId, adminEmail)
    const result = await caAdminClientService.uploadElectionCensus(
      portalElectionId,
      FIXED_MERKLE_TREE_CAPACITY,
      normalizedCsv,
      grant.accessToken,
    )

    await electionsService.synchronizeCensusUpload(portalElectionId, result.inserted)

    return result
  }
}

export const censusService = new CensusService()

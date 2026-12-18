import { VoteStatusNotFoundError } from '../domain/errors.js'
import type { ReceiptService } from '../services/receipt.service.js'
import type { VoteIntentStore } from '../services/vote-intent-store.service.js'
import type { RelayerVoteStatusResponse } from '../types/votePacket.js'

export interface GetVoteStatusDependencies {
  readonly receiptService: ReceiptService
  readonly voteStore: VoteIntentStore
}

export class GetVoteStatus {
  constructor(private readonly deps: GetVoteStatusDependencies) {}

  async execute(rawPayload: unknown): Promise<RelayerVoteStatusResponse> {
    const receipt = this.deps.receiptService.verify(rawPayload)
    const status = await this.deps.voteStore.readVoteStatus(receipt)
    if (!status) {
      throw new VoteStatusNotFoundError('No tracked vote was found for the provided signed receipt')
    }

    return status
  }
}

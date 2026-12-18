import { httpRequest } from './httpClient'
import { ELECTION_ENDPOINTS } from './endpoints'
import {
  parseCensusUploadResponse,
  parseElection,
  parseElectionPublicBundle,
  parseElectionResultsResponse,
  parseRoleUsers,
} from './parsers'
import type { Result } from '../lib/result'
import type { ApiError } from './httpClient'
import type {
  Election,
  ElectionPublicBundle,
  CensusUploadResponse,
  CreateElectionInput,
  RoleUser,
  ElectionRole,
  BatchMerklePathsResponse,
} from '../types'

export function createElection(input: CreateElectionInput): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.base,
    method: 'POST',
    body: { ...input, tier: 'premium' },
    parse: parseElection,
  })
}

export function getElection(id: string): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.byId(id),
    parse: parseElection,
  })
}

export function getElectionPublicBundle(id: string): Promise<Result<ElectionPublicBundle, ApiError>>
{
  return httpRequest<ElectionPublicBundle>({
    path: ELECTION_ENDPOINTS.publicBundle(id),
    auth: false,
    parse: parseElectionPublicBundle,
  })
}

export function updateElection(id: string, input: Partial<CreateElectionInput>): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.byId(id),
    method: 'PATCH',
    body: input,
    parse: parseElection,
  })
}

export function archiveElection(id: string): Promise<Result<void, ApiError>>
{
  return httpRequest<void>({
    path: ELECTION_ENDPOINTS.archive(id),
    method: 'POST',
  })
}

export function openRegistration(id: string): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.openRegistration(id),
    method: 'POST',
    parse: parseElection,
  })
}

export function freezeElectionCensus(id: string): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.freezeCensus(id),
    method: 'POST',
    parse: parseElection,
  })
}

export function openElection(id: string): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.open(id),
    method: 'POST',
    parse: parseElection,
  })
}

export function closeElection(id: string): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.close(id),
    method: 'POST',
    parse: parseElection,
  })
}

export function getElectionResults(
  id: string,
): Promise<Result<{ state: string; results: Record<string, number> | null; votesCount: number; options: string[] }, ApiError>>
{
  return httpRequest({
    path: ELECTION_ENDPOINTS.results(id),
    parse: parseElectionResultsResponse,
  })
}

export function uploadElectionCensus(id: string, csv: string): Promise<Result<CensusUploadResponse, ApiError>>
{
  return httpRequest<CensusUploadResponse>({
    path: ELECTION_ENDPOINTS.censusUpload(id),
    method: 'POST',
    body: { csv },
    parse: parseCensusUploadResponse,
  })
}

export function getElectionAdmins(id: string): Promise<Result<RoleUser[], ApiError>>
{
  return httpRequest<RoleUser[]>({
    path: ELECTION_ENDPOINTS.admins(id),
    parse: parseRoleUsers,
  })
}

export function getElectionAuditors(id: string): Promise<Result<RoleUser[], ApiError>>
{
  return httpRequest<RoleUser[]>({
    path: ELECTION_ENDPOINTS.auditors(id),
    parse: parseRoleUsers,
  })
}

export function getElectionVoters(id: string): Promise<Result<RoleUser[], ApiError>>
{
  return httpRequest<RoleUser[]>({
    path: ELECTION_ENDPOINTS.voters(id),
    parse: parseRoleUsers,
  })
}

export function addRole(electionId: string, userId: string, role: ElectionRole): Promise<Result<RoleUser, ApiError>>
{
  return httpRequest<RoleUser>({
    path: ELECTION_ENDPOINTS.roles(electionId),
    method: 'POST',
    body: { userId, role },
    parse: (value) => parseRoleUsers([value])[0],
  })
}

export function removeRole(electionId: string, userId: string, role: ElectionRole): Promise<Result<void, ApiError>>
{
  return httpRequest<void>({
    path: ELECTION_ENDPOINTS.role(electionId, userId, role),
    method: 'DELETE',
  })
}

export interface OnChainVoteStatusResponse {
  status: 'pending' | 'confirmed' | 'not_found'
  blockNumber: number | null
  blockHash: string | null
  blockTimestamp: number | null
  txHash: string | null
  nullifierHex: string
}

export function getOnChainVoteStatus(
  electionId: string,
  nullifierHex: string,
): Promise<Result<OnChainVoteStatusResponse, ApiError>>
{
  return httpRequest<OnChainVoteStatusResponse>({
    path: ELECTION_ENDPOINTS.voteStatus(electionId, nullifierHex),
  })
}

export function publishElectionResults(
  electionId: string,
): Promise<Result<Election, ApiError>>
{
  return httpRequest<Election>({
    path: ELECTION_ENDPOINTS.publishResults(electionId),
    method: 'POST',
    parse: parseElection,
  })
}

export function fetchBatchMerklePaths(
  electionId: string,
  indices: number[],
): Promise<Result<BatchMerklePathsResponse, ApiError>>
{
  return httpRequest<BatchMerklePathsResponse>({
    path: ELECTION_ENDPOINTS.batchMerklePaths(electionId),
    method: 'POST',
    body: { indices },
    auth: false,
  })
}

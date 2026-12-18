import type { Request } from 'express'
import { Router } from 'express'
import { z } from 'zod'

function param(req: Request, name: string): string {
  return req.params[name] as string
}
import { electionsService } from '../../services/elections.service.js'
import { validate } from '../../middleware/validate.middleware.js'
import {
  buildInternalElectionConfig,
  computeElectionConfigETag,
} from '../../services/elections/internal-election-config.js'
import {
  buildInternalElectionState,
  computeElectionStateETag,
} from '../../services/elections/internal-election-state.js'

const router = Router()

const portalElectionIdParam = z.object({
  portalElectionId: z.string().uuid('portalElectionId must be a valid UUID'),
})

const ethAddressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid Ethereum address')
const bytes32Schema = z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'Invalid 32-byte hex value')

const importDeployedContractsSchema = z.object({
  chainRef: z.string().trim().min(1, 'chainRef is required'),
  electionContract: ethAddressSchema,
  verifierContract: ethAddressSchema,
  chainId: z.string().min(1, 'chainId is required'),
  blockNumber: z.number().int().min(0),
  blockHash: bytes32Schema,
  txHash: bytes32Schema,
  deployer: ethAddressSchema,
  verifierKind: z.string().min(1).nullable().optional(),
})

const importDkgArtifactSchema = z.object({
  specVersion: z.literal('1'),
  protocolElectionId: z.string()
    .regex(/^0x[a-fA-F0-9]{64}$/, 'protocolElectionId must be a canonical 32-byte hex value'),
  tallyPublicKey: z.string()
    .regex(/^0x[a-fA-F0-9]+$/, 'tallyPublicKey must be a 0x-prefixed hex string')
    .min(66, 'tallyPublicKey is too short'),
  threshold: z.number().int().min(1),
  trusteeCount: z.number().int().min(1),
  ceremonyId: z.string().min(1),
  trustees: z.array(z.object({
    trusteeId: z.string().trim().min(1),
    trusteeIndex: z.number().int().min(1),
    operationalPublicKey: z.string().regex(/^0x[a-fA-F0-9]+$/),
  })).min(1),
  commitments: z.array(z.object({
    trusteeId: z.string().trim().min(1),
    trusteeIndex: z.number().int().min(1),
    values: z.array(z.string().regex(/^0x[a-fA-F0-9]+$/)).min(1),
  })).min(1),
  transcriptHash: z.string()
    .regex(/^0x[a-fA-F0-9]{64}$/)
    .nullable(),
  completedAt: z.string().datetime(),
  artifactHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
})

const importTallyResultSchema = z.object({
  specVersion: z.literal('1'),
  protocolElectionId: z.string()
    .regex(/^0x[a-fA-F0-9]{64}$/, 'protocolElectionId must be a canonical 32-byte hex value'),
  tallyId: z.string().trim().min(1),
  candidateCount: z.number().int().min(1),
  votes: z.array(
    z.union([
      z.number().int().min(0),
      z.string().regex(/^\d+$/),
    ]),
  ).min(1),
  threshold: z.number().int().min(1),
  requiredTrustees: z.number().int().min(1),
  participatingTrustees: z.number().int().min(1),
  completedAt: z.string().datetime(),
  resultHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
})

// ──────────────────────────────────────────────────────────
// GET /elections/:portalElectionId/deployment-config  — DevOps/scripts
// ──────────────────────────────────────────────────────────

router.get('/:portalElectionId/deployment-config',
  validate({ params: portalElectionIdParam }),
  async (req, res, next) => {
    try {
      const config = await electionsService.getInternalDeploymentConfig(param(req, 'portalElectionId'))
      res.setHeader('Cache-Control', 'no-store')
      res.json(config)
    } catch (err) {
      next(err)
    }
  },
)

// ──────────────────────────────────────────────────────────
// GET /elections/:portalElectionId/config  — Relayer
// ──────────────────────────────────────────────────────────

router.get('/:portalElectionId/config',
  validate({ params: portalElectionIdParam }),
  async (req, res, next) => {
    try {
      const data = await electionsService.getInternalConfig(param(req, 'portalElectionId'))
      const etag = computeElectionConfigETag(data, data.artifactsConfig, data.onChainState)

      if (req.headers['if-none-match'] === etag) {
        res.status(304).end()
        return
      }

      const config = buildInternalElectionConfig(data, data.artifactsConfig, data.onChainState)
      res.setHeader('ETag', etag)
      res.setHeader('Cache-Control', 'no-cache')
      res.json(config)
    } catch (err) {
      next(err)
    }
  },
)

// ──────────────────────────────────────────────────────────
// GET /elections/:portalElectionId/state  — CA
// ──────────────────────────────────────────────────────────

router.get('/:portalElectionId/state',
  validate({ params: portalElectionIdParam }),
  async (req, res, next) => {
    try {
      const data = await electionsService.getInternalState(param(req, 'portalElectionId'))
      const etag = computeElectionStateETag(data)

      if (req.headers['if-none-match'] === etag) {
        res.status(304).end()
        return
      }

      const state = await buildInternalElectionState(data)
      res.setHeader('ETag', etag)
      res.setHeader('Cache-Control', 'no-cache')
      res.json(state)
    } catch (err) {
      next(err)
    }
  },
)

// ──────────────────────────────────────────────────────────
// POST /elections/:portalElectionId/import-deployed-contracts  — DevOps/scripts
// ──────────────────────────────────────────────────────────

router.post('/:portalElectionId/import-deployed-contracts',
  validate({ params: portalElectionIdParam, body: importDeployedContractsSchema }),
  async (req, res, next) => {
    try {
      const election = await electionsService.importDeployedContracts(param(req, 'portalElectionId'), {
        electionContract: req.body.electionContract,
        verifierContract: req.body.verifierContract,
        chainRef: req.body.chainRef,
        chainId: req.body.chainId,
        blockNumber: req.body.blockNumber,
        blockHash: req.body.blockHash,
        txHash: req.body.txHash,
        deployer: req.body.deployer,
        verifierKind: req.body.verifierKind ?? null,
        importedBy: typeof req.headers['x-caller-service'] === 'string'
          ? req.headers['x-caller-service']
          : null,
      })
      res.json(election)
    } catch (err) {
      next(err)
    }
  },
)

// ──────────────────────────────────────────────────────────
// POST /elections/:portalElectionId/import-dkg-artifact  — TrusteeRouter
// ──────────────────────────────────────────────────────────

router.post('/:portalElectionId/import-dkg-artifact',
  validate({ params: portalElectionIdParam, body: importDkgArtifactSchema }),
  async (req, res, next) => {
    try {
      const election = await electionsService.importDkgArtifact(param(req, 'portalElectionId'), {
        specVersion: req.body.specVersion,
        protocolElectionId: req.body.protocolElectionId,
        tallyPublicKey: req.body.tallyPublicKey,
        threshold: req.body.threshold,
        trusteeCount: req.body.trusteeCount,
        ceremonyId: req.body.ceremonyId,
        trustees: req.body.trustees,
        commitments: req.body.commitments,
        transcriptHash: req.body.transcriptHash,
        completedAt: req.body.completedAt,
        artifactHash: req.body.artifactHash,
      })
      res.json(election)
    } catch (err) {
      next(err)
    }
  },
)

// ──────────────────────────────────────────────────────────
// POST /elections/:portalElectionId/import-tally-result  — TrusteeRouter
// ──────────────────────────────────────────────────────────

router.post('/:portalElectionId/import-tally-result',
  validate({ params: portalElectionIdParam, body: importTallyResultSchema }),
  async (req, res, next) => {
    try {
      const election = await electionsService.importTallyResult(param(req, 'portalElectionId'), {
        specVersion: req.body.specVersion,
        protocolElectionId: req.body.protocolElectionId,
        tallyId: req.body.tallyId,
        candidateCount: req.body.candidateCount,
        votes: req.body.votes,
        threshold: req.body.threshold,
        requiredTrustees: req.body.requiredTrustees,
        participatingTrustees: req.body.participatingTrustees,
        completedAt: req.body.completedAt,
        resultHash: req.body.resultHash,
      })
      res.json(election)
    } catch (err) {
      next(err)
    }
  },
)

export default router

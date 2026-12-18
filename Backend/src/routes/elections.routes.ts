import { Router } from 'express'
import { electionsController } from '../controllers/elections.controller.js'
import { env } from '../config/env.js'
import { authMiddleware, optionalAuthMiddleware } from '../middleware/auth.middleware.js'
import { validate } from '../middleware/validate.middleware.js'
import { z } from 'zod'
import { ELECTION_TIERS } from '../../../Shared/crypto/contracts.js'

const router = Router()

const trimmedText = (max: number, label: string) => z.string()
  .trim()
  .min(1, `${label} is required`)
  .max(max, `${label} is too long`)

const CENSUS_MAX_SIZE_BYTES = env.CENSUS_MAX_SIZE_BYTES

const optionalTrimmedText = (max: number) => z.string()
  .trim()
  .max(max, 'Value is too long')
  .optional()

const optionSchema = trimmedText(120, 'Option')

function uniqueOptionsSchema() {
  return z.array(optionSchema)
    .min(2, 'At least 2 options required')
    .max(20, 'At most 20 options are allowed')
    .superRefine((options, ctx) => {
      const seen = new Map<string, number>()

      options.forEach((option, index) => {
        const normalized = option.toLowerCase()
        const firstIndex = seen.get(normalized)

        if (firstIndex !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index],
            message: `Option "${option}" is duplicated with option ${firstIndex + 1}`,
          })
          return
        }

        seen.set(normalized, index)
      })
    })
}

const voterAccessConfigSchema = z.object({
  mode: z.literal('csv-upload'),
})

// ──────────────────────────────────────────────────────────
// Validation schemas
// ──────────────────────────────────────────────────────────

const createElectionSchema = z.object({
  title: trimmedText(500, 'Title'),
  description: optionalTrimmedText(2000),
  options: uniqueOptionsSchema(),
  openTime: z.string().datetime({ message: 'openTime must be a valid ISO date' }),
  closeTime: z.string().datetime({ message: 'closeTime must be a valid ISO date' }),
  tier: z.enum(ELECTION_TIERS).default('free'),
  trusteesConfig: z.unknown().optional(),
  voterAccessConfig: voterAccessConfigSchema.default({ mode: 'csv-upload' }),
})

const updateElectionSchema = z.object({
  title: trimmedText(500, 'Title').optional(),
  description: optionalTrimmedText(2000),
  options: uniqueOptionsSchema().optional(),
  openTime: z.string().datetime().optional(),
  closeTime: z.string().datetime().optional(),
  voterAccessConfig: voterAccessConfigSchema.optional(),
})

const uploadCensusSchema = z.object({
  csv: z.string()
    .trim()
    .min(1, 'csv is required')
    .max(CENSUS_MAX_SIZE_BYTES, `csv exceeds the maximum size of ${CENSUS_MAX_SIZE_BYTES} bytes`),
})

const idParamSchema = z.object({
  id: z.string().uuid('Invalid election ID'),
})


const addRoleSchema = z.object({
  userId: z.string().uuid('Invalid user ID'),
  role: z.enum(['ADMIN', 'VOTER', 'AUDITOR']),
})

const removeRoleParamsSchema = z.object({
  id: z.string().uuid('Invalid election ID'),
  userId: z.string().uuid('Invalid user ID'),
  role: z.enum(['ADMIN', 'VOTER', 'AUDITOR']),
})

const linkVoteSchema = z.object({
  receiptHash: z.string()
    .regex(/^0x[a-fA-F0-9]{64}$/, 'receiptHash must be a 32-byte hex value')
    .optional(),
})

// ──────────────────────────────────────────────────────────
// CRUD routes
// ──────────────────────────────────────────────────────────

router.post('/',
  authMiddleware,
  validate({ body: createElectionSchema }),
  (req, res, next) => { electionsController.create(req, res).catch(next) },
)

router.get('/:id/public-bundle',
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.getPublicBundle(req, res).catch(next) },
)

const batchMerklePathsSchema = z.object({
  // Upper bound: sqrt(MAX_VOTERS) for the largest supported census (2^16 = 65536 → sqrt = 256).
  // Clients use k = max(10, round(sqrt(N))) so this comfortably covers all cases.
  indices: z.array(z.number().int().nonnegative()).min(1).max(256),
})

router.post('/:id/census/batch-merkle-paths',
  validate({ params: idParamSchema, body: batchMerklePathsSchema }),
  (req, res, next) => { electionsController.batchMerklePaths(req, res).catch(next) },
)

router.get('/:id',
  optionalAuthMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.getById(req, res).catch(next) },
)

router.patch('/:id',
  authMiddleware,
  validate({ params: idParamSchema, body: updateElectionSchema }),
  (req, res, next) => { electionsController.update(req, res).catch(next) },
)

router.delete('/:id',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.delete(req, res).catch(next) },
)

router.post('/:id/archive',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.archive(req, res).catch(next) },
)

// ──────────────────────────────────────────────────────────
// State transitions
// ──────────────────────────────────────────────────────────

router.post('/:id/open-registration',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.openRegistration(req, res).catch(next) },
)

router.post('/:id/freeze-census',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.freezeCensus(req, res).catch(next) },
)

router.post('/:id/open',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.open(req, res).catch(next) },
)

router.post('/:id/close',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.close(req, res).catch(next) },
)

// ──────────────────────────────────────────────────────────
// State and results
// ──────────────────────────────────────────────────────────

router.get('/:id/results',
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.getResults(req, res).catch(next) },
)

const voteStatusQuerySchema = z.object({
  nullifier: z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'nullifier must be a 32-byte hex value'),
})

router.get('/:id/vote-status',
  validate({ params: idParamSchema, query: voteStatusQuerySchema }),
  (req, res, next) => { electionsController.getVoteStatus(req, res).catch(next) },
)

router.post('/:id/census',
  authMiddleware,
  validate({ params: idParamSchema, body: uploadCensusSchema }),
  (req, res, next) => { electionsController.uploadCensus(req, res).catch(next) },
)

// ──────────────────────────────────────────────────────────
// Roles management
// ──────────────────────────────────────────────────────────

router.post('/:id/roles',
  authMiddleware,
  validate({ params: idParamSchema, body: addRoleSchema }),
  (req, res, next) => { electionsController.addRole(req, res).catch(next) },
)

router.delete('/:id/roles/:userId/:role',
  authMiddleware,
  validate({ params: removeRoleParamsSchema }),
  (req, res, next) => { electionsController.removeRole(req, res).catch(next) },
)

router.get('/:id/admins',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.getAdmins(req, res).catch(next) },
)

router.get('/:id/auditors',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.getAuditors(req, res).catch(next) },
)

router.get('/:id/voters',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.getVoters(req, res).catch(next) },
)

// ──────────────────────────────────────────────────────────
// Link vote participation
// ──────────────────────────────────────────────────────────

router.post('/:id/link-vote',
  authMiddleware,
  validate({ params: idParamSchema, body: linkVoteSchema }),
  (req, res, next) => { electionsController.linkVote(req, res).catch(next) },
)

router.post('/:id/publish-results',
  authMiddleware,
  validate({ params: idParamSchema }),
  (req, res, next) => { electionsController.publishResults(req, res).catch(next) },
)

export default router

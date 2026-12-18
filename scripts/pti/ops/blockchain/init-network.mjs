#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/isego/init-isego.sh (P24 Phase 3)
// Command renamed from init-isego → init-network (P24 target API; no backwards alias).
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildInitNetworkPlan } from '../../../../Shared/cli/src/domain/blockchain/init-network.plan.ts'

await runOp({
  command: 'ops blockchain init-network',
  description: 'One-time bootstrap for the ISEGO coordinator host (Besu + WireGuard setup).',
  allowedModes: ['production-isego'],
  requiredConfirms: ['cluster'],
  buildPlan: buildInitNetworkPlan,
  apply: applyShFallback(
    () => 'Blockchain/Blockchain-VPN/isego/init-isego.sh',
  ),
})

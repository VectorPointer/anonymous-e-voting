#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/external/bootstrap-node.sh (P24 Phase 3)
import { runOp, shFallbackOp } from '../../../../Shared/cli/src/runtime/index.ts'

await runOp(shFallbackOp({
  command: 'ops blockchain bootstrap-node',
  description: 'Bootstrap an external operator validator node.',
  allowedModes: ['external-operator'],
  shScript: 'Blockchain/Blockchain-VPN/external/bootstrap-node.sh',
}))

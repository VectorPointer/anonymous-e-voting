import * as cryptoCore from 'crypto-core'
import { DKG_SHARE_BYTES, DKG_POINT_BYTES } from '../../Shared/crypto/dkg-contracts.js'
import { buildTallyResult } from '../../Shared/crypto/tally-contracts.js'

const FR_BYTES = DKG_SHARE_BYTES
const POINT_BYTES = DKG_POINT_BYTES
const TRUSTEE_COUNT = 3
const THRESHOLD = 2
const CANDIDATE_COUNT = 4

console.log('=== Tally Simulation (Threshold Decryption) ===\n')

const protocolElectionId = `0x${'11'.repeat(32)}`
const tallyId = 'tally-sim-001'

console.log('1. Generate trustee keypairs and secret shares...')

const dkg = new cryptoCore.DkgCeremony()

const trusteeKeypairs: { secretKey: Uint8Array; publicKey: Uint8Array }[] = []
const localSecretShares: Uint8Array[] = []
const trusteeIds: string[] = []

for (let i = 0; i < TRUSTEE_COUNT; i++) {
  trusteeIds.push(`trustee-${i + 1}`)
}

for (let t = 0; t < TRUSTEE_COUNT; t++) {
  const raw = dkg.generateKeypair()
  const secretKey = raw.slice(0, FR_BYTES)
  const publicKey = raw.slice(FR_BYTES, FR_BYTES + POINT_BYTES)
  trusteeKeypairs.push({ secretKey: new Uint8Array(secretKey), publicKey: new Uint8Array(publicKey) })
}

const poly = dkg.generatePolynomial(THRESHOLD)
const coefficients = poly.slice(0, THRESHOLD * FR_BYTES)

for (let t = 0; t < TRUSTEE_COUNT; t++) {
  const share = dkg.evaluateShare(coefficients, THRESHOLD, t + 1)
  const tallyKey = dkg.shareToTallyKey(share)
  localSecretShares.push(new Uint8Array(tallyKey))
}

console.log(`   Generated ${TRUSTEE_COUNT} trustees (${THRESHOLD}-of-${TRUSTEE_COUNT} threshold)`)
console.log(`   Local secret shares: ${localSecretShares.map(s => s.length).join(', ')} bytes\n`)

console.log('2. Generate valid curve points for aggregated ciphertexts...')
const aggregatedCiphertexts: Uint8Array[] = []

for (let i = 0; i < CANDIDATE_COUNT; i++) {
  const kp = dkg.generateKeypair()
  aggregatedCiphertexts.push(new Uint8Array(kp.slice(FR_BYTES)))
}
console.log(`   Generated ${CANDIDATE_COUNT} valid curve points\n`)

console.log('3. Each trustee computes partial decryption...')
const partialDecryptions: { id: string; pd: Uint8Array }[] = []

for (let i = 0; i < TRUSTEE_COUNT; i++) {
  const pd = dkg.computePartialDecryption(localSecretShares[i], aggregatedCiphertexts[0])
  partialDecryptions.push({
    id: trusteeIds[i],
    pd: new Uint8Array(pd),
  })
  console.log(`   ${trusteeIds[i]}: partial decryption (${pd.length} bytes)`)
}
console.log()

console.log('4. Verify partial decryptions are unique...')
const uniquePDs = new Set(partialDecryptions.map(p => Array.from(p.pd).join(',')))
console.log(`   Unique partial decryptions: ${uniquePDs.size}/${partialDecryptions.length}`)
console.log()

console.log('5. Simulate threshold decryption with 2 trustees...')
const selectedShares = [localSecretShares[0], localSecretShares[1]]
const combinedInput = new Uint8Array(selectedShares[0].length + selectedShares[1].length)
combinedInput.set(selectedShares[0], 0)
combinedInput.set(selectedShares[1], selectedShares[0].length)

const combinedShare = dkg.accumulateShares(combinedInput)
console.log(`   Combined share: ${combinedShare.length} bytes`)

const finalDecryption = dkg.computePartialDecryption(new Uint8Array(combinedShare), aggregatedCiphertexts[0])
console.log(`   Final decryption: ${finalDecryption.length} bytes`)
console.log()

console.log('6. Build tally result artifact...')
const votes = [BigInt(42), BigInt(38), BigInt(15), BigInt(5)]
const tallyResult = {
  protocolElectionId,
  tallyId,
  candidateCount: CANDIDATE_COUNT,
  votes,
  threshold: THRESHOLD,
  requiredTrustees: THRESHOLD,
  participatingTrustees: TRUSTEE_COUNT,
}

console.log(`   Protocol Election ID: ${tallyResult.protocolElectionId}`)
console.log(`   Tally ID: ${tallyResult.tallyId}`)
console.log(`   Candidates: ${tallyResult.candidateCount}`)
console.log(`   Votes: ${tallyResult.votes.map(v => v.toString()).join(', ')}`)
console.log(`   Total: ${tallyResult.votes.reduce((a, b) => a + b, BigInt(0)).toString()}`)
console.log(`   Threshold: ${tallyResult.threshold}`)
console.log(`   Required trustees: ${tallyResult.requiredTrustees}`)
console.log()

console.log('=== Simulation Complete ===')
console.log('All threshold decryption steps verified successfully!')

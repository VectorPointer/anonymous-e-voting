export interface ResolvedCryptoCoreArtifacts {
  jsUrl: string
  jsHash: string
  wasmUrl: string
  wasmHash: string
}

export type ProtocolSpecVersion = '2'

export interface WasmHandle {
  free(): void
}

export interface FrozenCensusSnapshot {
  specVersion: ProtocolSpecVersion
  portalElectionId: string
  protocolElectionId: string
  merkleTreeDepth: number
  commitmentCount: number
  commitments: string[]
}

export interface MerklePathSibling {
  hash: string
  position: 'left' | 'right'
}

export interface MerklePathBundle {
  portalElectionId: string
  commitment: string
  merkleRoot: string
  siblings: MerklePathSibling[]
  depth: number
}

export interface VoteCiphertextPoint {
  x: string
  y: string
}

export interface VoteCiphertext {
  R: VoteCiphertextPoint
  C: VoteCiphertextPoint
}

export interface VoteSubmissionPayload {
  specVersion: ProtocolSpecVersion
  protocolElectionId: string
  merkleRoot: string
  nullifier: string
  tallyPublicKey: string
  ciphertexts: VoteCiphertext[]
  zkProof: string
}

export interface CryptoIdentity extends WasmHandle {
  seal(passphrase: string): Uint8Array
  publicKey(): Uint8Array
  commitmentForElection(protocolElectionIdBytes: Uint8Array): Uint8Array
}

export interface CryptoMerklePath extends WasmHandle {
  merkleRoot(): Uint8Array
  toRecord(portalElectionId: string): MerklePathBundle
}

export interface CryptoCensus extends WasmHandle {
  root(): Uint8Array
  getPath(index: number): CryptoMerklePath
}

export type CryptoElectionPackage = WasmHandle

export interface CryptoVotePacket extends WasmHandle {
  toSubmissionPayload(specVersion: string, protocolElectionId: string): { specVersion: ProtocolSpecVersion; protocolElectionId: string; merkleRoot: string; nullifier: string; tallyPublicKey: string; ciphertexts: VoteCiphertext[]; zkProof: string }
}

export interface IdentityClass {
  create(): CryptoIdentity
  fromEncrypted(sealedIdentity: Uint8Array, passphrase: string): CryptoIdentity
  sealSecretKey(secretKeyBytes: Uint8Array, passphrase: string): Uint8Array
}

export interface MerklePathClass {
  fromRecord(record: MerklePathBundle): CryptoMerklePath
}

export interface CensusClass {
  create(commitmentsFlat: Uint8Array): CryptoCensus
  fromSnapshot(snapshot: FrozenCensusSnapshot): CryptoCensus
}

export interface ElectionPackageClass {
  create(
    protocolElectionIdBytes: Uint8Array,
    merklePath: CryptoMerklePath,
    voteKeysBundle: Uint8Array,
  ): CryptoElectionPackage
}

export interface VoteClass {
  prove(
    identity: CryptoIdentity,
    ballot: Uint8Array,
    electionPackage: CryptoElectionPackage,
  ): CryptoVotePacket
  verify(
    votePacket: CryptoVotePacket,
    electionPackage: CryptoElectionPackage,
  ): boolean
}

export interface CryptoCoreBrowserModule {
  default(input?: BufferSource | Response | URL | string): Promise<unknown>
  Identity: IdentityClass
  MerklePath: MerklePathClass
  Census: CensusClass
  ElectionPackage: ElectionPackageClass
  Vote: VoteClass
}

export interface CreateRegistrationInput {
  protocolElectionId: string
  pin: string
}

export interface CreateRegistrationResult {
  sealedIdentity: Uint8Array
  commitment: string
  publicKey: Uint8Array
}

export interface BuildMerklePathInput {
  snapshot: FrozenCensusSnapshot
  expectedRoot: string
  commitment: string
  portalElectionId: string
}

export interface BuildVoteSubmissionInput {
  sealedIdentity: Uint8Array
  pin: string
  protocolElectionId: string
  merklePath: MerklePathBundle
  voteKeysBundle: Uint8Array
  specVersion: ProtocolSpecVersion
  candidateCount: number
  selectedOption: number
}

export function fetchVerifiedBytes(
  url: string,
  expectedHash: string,
  label: string,
): Promise<Uint8Array>

export function fetchVoteKeysBundle(
  url: string,
  expectedHash: string,
): Promise<Uint8Array>

export function fetchVerifiedJson<T>(
  url: string,
  expectedHash: string,
  label: string,
  parse: (value: unknown) => T,
): Promise<T>

export function loadCryptoCoreRuntime(
  artifacts: ResolvedCryptoCoreArtifacts,
): Promise<CryptoCoreBrowserModule>

export function restoreIdentity(
  runtime: CryptoCoreBrowserModule,
  sealedIdentity: Uint8Array,
  passphrase: string,
): CryptoIdentity

export function sealLegacySecret(
  runtime: CryptoCoreBrowserModule,
  secretHex: string,
  passphrase: string,
): Uint8Array

export function createRegistration(
  runtime: CryptoCoreBrowserModule,
  input: CreateRegistrationInput,
): CreateRegistrationResult

export function buildMerklePath(
  runtime: CryptoCoreBrowserModule,
  input: BuildMerklePathInput,
): MerklePathBundle

export function buildVoteSubmission(
  runtime: CryptoCoreBrowserModule,
  input: BuildVoteSubmissionInput,
): VoteSubmissionPayload

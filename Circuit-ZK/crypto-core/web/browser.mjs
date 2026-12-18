const FIELD_BYTES = 32;
const runtimeCache = new Map();

function ensureString(value, label) {
  if (typeof value !== "string") {
    throw new Error(`${label} must be a string`);
  }

  return value.trim();
}

function normalizeHex(value, label = "value") {
  const trimmed = ensureString(value, label);
  if (!/^0x[a-fA-F0-9]+$/.test(trimmed) || trimmed.length % 2 !== 0) {
    throw new Error(`${label} must be a 0x-prefixed hex string with an even number of digits`);
  }

  return `0x${trimmed.slice(2).toLowerCase()}`;
}

function normalizeFieldHex32(value, label = "value") {
  const normalized = normalizeHex(value, label);
  if (normalized.length !== FIELD_BYTES * 2 + 2) {
    throw new Error(`${label} must be a 32-byte canonical hex value`);
  }

  return normalized;
}

function hexToBytes(value, label = "value") {
  const normalized = normalizeHex(value, label).slice(2);
  const bytes = new Uint8Array(normalized.length / 2);

  for (let index = 0; index < normalized.length; index += 2) {
    bytes[index / 2] = Number.parseInt(normalized.slice(index, index + 2), 16);
  }

  return bytes;
}

function bytesToHex(bytes) {
  return `0x${Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
}

function fieldHexToBytes(value, label = "value") {
  return Uint8Array.from(hexToBytes(normalizeFieldHex32(value, label))).reverse();
}

function bytesToFieldHex(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error("field bytes must be a Uint8Array");
  }
  if (bytes.length !== FIELD_BYTES) {
    throw new Error(`field element bytes must be exactly ${FIELD_BYTES} bytes`);
  }

  return bytesToHex(Uint8Array.from(bytes).reverse());
}

function normalizeFieldHexList(values, label = "values") {
  if (!Array.isArray(values)) {
    throw new Error(`${label} must be an array`);
  }

  const normalized = values.map((value, index) =>
    normalizeFieldHex32(value, `${label}[${index}]`),
  );
  if (normalized.length === 0) {
    throw new Error(`${label} must contain at least one commitment`);
  }

  const unique = Array.from(new Set(normalized));
  if (unique.length !== normalized.length) {
    throw new Error(`${label} contains duplicate commitments`);
  }

  return unique.sort();
}

function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function normalizeExpectedHash(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("expectedHash must be a non-empty string");
  }

  return value.trim().toLowerCase();
}

async function computeSha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(digest)).toLowerCase();
}

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url} (${response.status})`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

async function importVerifiedModule(jsUrl, jsHash) {
  const sourceBytes = await fetchVerifiedBytes(jsUrl, jsHash, "crypto-core browser entry");
  const source = new TextDecoder().decode(sourceBytes);
  const objectUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));

  try {
    return await import(/* @vite-ignore */ objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function requireMethod(value, upgradeHint) {
  if (typeof value !== "function") {
    throw new Error(
      `The published crypto-core browser artifact is outdated. Rebuild it with ${upgradeHint}.`,
    );
  }

  return value;
}

function freeHandle(handle) {
  if (handle && typeof handle.free === "function") {
    handle.free();
  }
}

function buildOneHotBallot(candidateCount, selectedOption) {
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error("candidateCount must be a positive integer");
  }

  if (
    !Number.isInteger(selectedOption) ||
    selectedOption < 0 ||
    selectedOption >= candidateCount
  ) {
    throw new Error("selectedOption is out of range for the current election");
  }

  const ballot = new Uint8Array(candidateCount);
  ballot[selectedOption] = 1;
  return ballot;
}

export async function fetchVerifiedBytes(url, expectedHash, label) {
  const bytes = await fetchBytes(url);
  const actualHash = await computeSha256Hex(bytes);
  if (actualHash !== normalizeExpectedHash(expectedHash)) {
    throw new Error(`${label} hash mismatch`);
  }

  return bytes;
}

export async function fetchVoteKeysBundle(url, expectedHash) {
  return fetchVerifiedBytes(url, expectedHash, "vote keys bundle");
}

export async function fetchVerifiedJson(url, expectedHash, label, parse) {
  if (typeof parse !== "function") {
    throw new Error("parse must be a function");
  }

  const bytes = await fetchVerifiedBytes(url, expectedHash, label);
  const raw = new TextDecoder().decode(bytes);
  return parse(JSON.parse(raw));
}

export async function loadCryptoCoreRuntime(artifacts) {
  const cacheKey = JSON.stringify(artifacts);
  const cached = runtimeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const runtimePromise = (async () => {
    const module = await importVerifiedModule(artifacts.jsUrl, artifacts.jsHash);
    const wasmBytes = await fetchVerifiedBytes(
      artifacts.wasmUrl,
      artifacts.wasmHash,
      "crypto-core wasm binary",
    );
    await module.default(toArrayBuffer(wasmBytes));
    return module;
  })();

  runtimeCache.set(cacheKey, runtimePromise);
  return runtimePromise;
}

export function restoreIdentity(runtime, sealedIdentity, passphrase) {
  const fromEncrypted = requireMethod(
    runtime?.Identity?.fromEncrypted,
    "Identity.fromEncrypted()",
  );
  return fromEncrypted(sealedIdentity, passphrase);
}

export function sealLegacySecret(runtime, secretHex, passphrase) {
  const sealSecretKey = requireMethod(
    runtime?.Identity?.sealSecretKey,
    "Identity.sealSecretKey()",
  );
  return sealSecretKey(fieldHexToBytes(secretHex, "secretHex"), passphrase);
}

export function createRegistration(runtime, { protocolElectionId, pin }) {
  const createIdentity = requireMethod(runtime?.Identity?.create, "Identity.create()");
  const identity = createIdentity();

  try {
    const commitmentForElection = requireMethod(
      identity.commitmentForElection,
      "Identity.commitmentForElection()",
    );
    const commitmentBytes = commitmentForElection.call(
      identity,
      fieldHexToBytes(protocolElectionId, "protocolElectionId"),
    );
    return {
      sealedIdentity: Uint8Array.from(identity.seal(pin)),
      commitment: bytesToFieldHex(commitmentBytes),
      publicKey: Uint8Array.from(identity.publicKey()),
    };
  } finally {
    freeHandle(identity);
  }
}

export function buildMerklePath(runtime, { snapshot, expectedRoot, commitment, portalElectionId }) {
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error("snapshot must be an object");
  }
  if (snapshot.commitmentCount !== snapshot.commitments.length) {
    throw new Error("Frozen census snapshot commitmentCount does not match commitments.length");
  }

  const fromSnapshot = requireMethod(runtime?.Census?.fromSnapshot, "Census.fromSnapshot()");
  const census = fromSnapshot(snapshot);

  try {
    const normalizedExpectedRoot = normalizeFieldHex32(expectedRoot, "expectedRoot");
    if (bytesToFieldHex(census.root()) !== normalizedExpectedRoot) {
      throw new Error(
        "The published frozen census snapshot does not reconstruct the election Merkle root.",
      );
    }

    const normalizedCommitment = normalizeFieldHex32(commitment, "commitment");
    const sortedCommitments = normalizeFieldHexList(
      snapshot.commitments,
      "Frozen census snapshot.commitments",
    );
    const leafIndex = sortedCommitments.indexOf(normalizedCommitment);
    if (leafIndex === -1) {
      throw new Error("commitment not found in frozen census snapshot");
    }

    const merklePath = census.getPath(leafIndex);
    try {
      const toRecord = requireMethod(merklePath.toRecord, "MerklePath.toRecord()");
      if (bytesToFieldHex(merklePath.merkleRoot()) !== normalizedExpectedRoot) {
        throw new Error(
          "The locally reconstructed Merkle path does not match the frozen election root.",
        );
      }

      const record = toRecord.call(merklePath, portalElectionId);
      return {
        portalElectionId: record.portalElectionId,
        commitment: record.commitment,
        merkleRoot: record.merkleRoot,
        siblings: record.siblings,
        depth: record.depth,
      };
    } finally {
      freeHandle(merklePath);
    }
  } finally {
    freeHandle(census);
  }
}

export function buildVoteSubmission(
  runtime,
  {
    sealedIdentity,
    pin,
    protocolElectionId,
    merklePath,
    voteKeysBundle,
    specVersion,
    candidateCount,
    selectedOption,
  },
) {
  const identity = restoreIdentity(runtime, sealedIdentity, pin);
  const fromRecord = requireMethod(runtime?.MerklePath?.fromRecord, "MerklePath.fromRecord()");
  const createElectionPackage = requireMethod(
    runtime?.ElectionPackage?.create,
    "ElectionPackage.create()",
  );
  const proveVote = requireMethod(runtime?.Vote?.prove, "Vote.prove()");
  const verifyVote = requireMethod(runtime?.Vote?.verify, "Vote.verify()");

  let merklePathHandle = null;
  let electionPackage = null;
  let votePacket = null;

    try {
    merklePathHandle = fromRecord({
      portalElectionId: merklePath.portalElectionId,
      commitment: merklePath.commitment,
      merkleRoot: merklePath.merkleRoot,
      siblings: merklePath.siblings,
      depth: merklePath.depth,
    });
    electionPackage = createElectionPackage(
      fieldHexToBytes(protocolElectionId, "protocolElectionId"),
      merklePathHandle,
      voteKeysBundle,
    );
    votePacket = proveVote(
      identity,
      buildOneHotBallot(candidateCount, selectedOption),
      electionPackage,
    );

    if (!verifyVote(votePacket, electionPackage)) {
      throw new Error("Local crypto-core verification failed for the generated vote packet.");
    }

    const toSubmissionPayload = requireMethod(
      votePacket.toSubmissionPayload,
      "VotePacket.toSubmissionPayload()",
    );
    const payload = toSubmissionPayload.call(
      votePacket,
      specVersion,
      normalizeFieldHex32(protocolElectionId, "protocolElectionId"),
    );
    return {
      specVersion: payload.specVersion,
      protocolElectionId,
      merkleRoot: payload.merkleRoot,
      nullifier: payload.nullifier,
      tallyPublicKey: payload.tallyPublicKey,
      ciphertexts: payload.ciphertexts,
      zkProof: payload.zkProof,
    };
  } finally {
    freeHandle(votePacket);
    freeHandle(electionPackage);
    freeHandle(merklePathHandle);
    freeHandle(identity);
  }
}

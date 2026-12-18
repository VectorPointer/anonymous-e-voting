import fs from "node:fs/promises";
import path from "node:path";

import { network } from "hardhat";
import solc from "solc";
import {
  buildGroth16ArtifactIntegrity,
  expectedGroth16PublicInputCount,
  parseVerifierPublicInputCount,
} from "../../Shared/crypto/zk-artifacts.js";

const FR_BYTES = 32;

function parseArgs(argv) {
  const options = {
    threshold: undefined,
    mockVerifier: false,
    mockAccept: true,
    authorities: [],
    output: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    switch (arg) {
      case "--owner":
        options.owner = argv[++index];
        break;
      case "--election-id":
        options.electionId = argv[++index];
        break;
      case "--merkle-root":
        options.merkleRoot = argv[++index];
        break;
      case "--snapshot-hash":
        options.snapshotHash = argv[++index];
        break;
      case "--candidate-count":
        options.candidateCount = Number.parseInt(argv[++index], 10);
        break;
      case "--tally-public-key":
        options.tallyPublicKey = argv[++index];
        break;
      case "--threshold":
        options.threshold = Number.parseInt(argv[++index], 10);
        break;
      case "--voting-start":
        options.votingStartsAt = argv[++index];
        break;
      case "--voting-end":
        options.votingEndsAt = argv[++index];
        break;
      case "--authority":
        options.authorities.push(argv[++index]);
        break;
      case "--verifier-source":
        options.verifierSource = argv[++index];
        break;
      case "--vote-keys-bundle":
        options.voteKeysBundlePath = argv[++index];
        break;
      case "--mock-verifier":
        options.mockVerifier = true;
        break;
      case "--mock-reject":
        options.mockAccept = false;
        break;
      case "--output":
        options.output = argv[++index];
        break;
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  // Fall back to environment variables for required fields (useful when
  // Hardhat v3 `run` cannot pass `--` script arguments).
  options.owner ??= process.env.DEPLOY_OWNER_ADDRESS || undefined;
  options.electionId ??= process.env.DEPLOY_ELECTION_ID || undefined;
  options.merkleRoot ??= process.env.DEPLOY_MERKLE_ROOT || undefined;
  options.snapshotHash ??= process.env.DEPLOY_SNAPSHOT_HASH || undefined;
  options.candidateCount ??= process.env.DEPLOY_CANDIDATE_COUNT
    ? Number.parseInt(process.env.DEPLOY_CANDIDATE_COUNT, 10)
    : undefined;
  options.tallyPublicKey ??= process.env.DEPLOY_TALLY_PUBLIC_KEY || undefined;
  options.threshold ??= process.env.DEPLOY_THRESHOLD
    ? Number.parseInt(process.env.DEPLOY_THRESHOLD, 10)
    : 1;
  options.votingStartsAt ??= process.env.DEPLOY_VOTING_STARTS_AT || undefined;
  options.votingEndsAt ??= process.env.DEPLOY_VOTING_ENDS_AT || undefined;
  if (options.authorities.length === 0 && process.env.DEPLOY_AUTHORITIES) {
    options.authorities = process.env.DEPLOY_AUTHORITIES
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }
  options.verifierSource ??= process.env.DEPLOY_VERIFIER_SOURCE || undefined;
  options.voteKeysBundlePath ??= process.env.DEPLOY_VOTE_KEYS_BUNDLE || undefined;
  if (!options.mockVerifier && process.env.DEPLOY_MOCK_VERIFIER === "1") {
    options.mockVerifier = true;
  }
  options.output ??= process.env.DEPLOY_OUTPUT || null;

  return options;
}

function printHelp() {
  console.log(`Usage: node ./scripts/run-hardhat.mjs run scripts/deploy.js --network localhost -- [options]

Required for a real deployment (CLI flags or environment variables):
  --election-id <uint256|0x...>     env: DEPLOY_ELECTION_ID
  --merkle-root <uint256|0x...>     env: DEPLOY_MERKLE_ROOT
  --snapshot-hash <0x...>           env: DEPLOY_SNAPSHOT_HASH
  --candidate-count <n>             env: DEPLOY_CANDIDATE_COUNT
  --tally-public-key <0x...>        env: DEPLOY_TALLY_PUBLIC_KEY
  --voting-start <unix|iso8601>     env: DEPLOY_VOTING_STARTS_AT
  --voting-end <unix|iso8601>       env: DEPLOY_VOTING_ENDS_AT

Optional:
  --owner <0x...>              Defaults to the deployer address.
                               env: DEPLOY_OWNER_ADDRESS
  --tally-public-key <0x...>   64-byte concatenation x||y in little-endian.
  --threshold <n>              Defaults to 1. env: DEPLOY_THRESHOLD
  --authority <0x...>          Repeatable. Defaults to the deployer address.
                               env: DEPLOY_AUTHORITIES=0x...,0x...
  --verifier-source <path>     Solidity source for the generated Groth16 verifier.
                               env: DEPLOY_VERIFIER_SOURCE
  --vote-keys-bundle <path>    Optional public vote-keys bundle for preflight K validation.
                               env: DEPLOY_VOTE_KEYS_BUNDLE
  --mock-verifier              Deploy MockGroth16Verifier instead of a generated verifier.
                               env: DEPLOY_MOCK_VERIFIER=1
  --mock-reject                When used with --mock-verifier, forces verify(...) to return false.
  --output <path>              Optional JSON file for the deployment summary.

CLI flags take precedence over environment variables.
`);
}

function requireValue(value, label) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`${label} is required`);
  }

  return value;
}

function parseUint256(value, label) {
  const raw = requireValue(value, label);

  try {
    return BigInt(raw);
  } catch {
    throw new Error(`${label} must be a valid uint256 value`);
  }
}

function parseHex(value, label) {
  const raw = requireValue(value, label).trim();
  if (!/^0x[0-9a-fA-F]+$/.test(raw) || raw.length % 2 !== 0) {
    throw new Error(`${label} must be a 0x-prefixed hex string with an even number of digits`);
  }

  return raw.toLowerCase();
}

function parseAddress(value, label) {
  const raw = requireValue(value, label).trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    throw new Error(`${label} must be a valid 0x-prefixed address`);
  }

  return raw;
}

function parseBytes32(value, label) {
  const raw = parseHex(value, label);
  if (raw.length !== 66) {
    throw new Error(`${label} must be exactly 32 bytes`);
  }

  return raw;
}

function parseTimestamp(value, label) {
  const raw = requireValue(value, label).trim();
  if (/^\d+$/.test(raw)) {
    return BigInt(raw);
  }

  const millis = Date.parse(raw);
  if (!Number.isFinite(millis)) {
    throw new Error(`${label} must be a unix timestamp in seconds or an ISO-8601 string`);
  }

  return BigInt(Math.floor(millis / 1000));
}

function hexToBytes(value) {
  const normalized = parseHex(value, "hex").slice(2);
  return Uint8Array.from(normalized.match(/.{2}/g).map((byte) => Number.parseInt(byte, 16)));
}

function leBytesToBigInt(bytes) {
  let value = 0n;
  for (let index = bytes.length - 1; index >= 0; index -= 1) {
    value = (value << 8n) | BigInt(bytes[index]);
  }
  return value;
}

function parseTallyPublicKey(value) {
  const bytes = hexToBytes(requireValue(value, "tally public key"));
  if (bytes.length !== FR_BYTES * 2) {
    throw new Error("tally public key must be exactly 64 bytes (x||y little-endian)");
  }

  return {
    x: leBytesToBigInt(bytes.slice(0, FR_BYTES)),
    y: leBytesToBigInt(bytes.slice(FR_BYTES)),
    hex: `0x${Buffer.from(bytes).toString("hex")}`,
  };
}

async function preflightVerifierArtifacts(options, candidateCount) {
  if (options.mockVerifier) {
    return null;
  }

  const verifierSourcePath = path.resolve(requireValue(options.verifierSource, "verifier source path"));
  const verifierSource = await fs.readFile(verifierSourcePath, "utf8");
  const verifierPublicInputCount = parseVerifierPublicInputCount(verifierSource);
  const expectedVerifierPublicInputCount = expectedGroth16PublicInputCount(candidateCount);

  if (verifierPublicInputCount !== expectedVerifierPublicInputCount) {
    throw new Error(
      `Verifier.sol nPub=${verifierPublicInputCount} does not match expected ${expectedVerifierPublicInputCount} for candidateCount=${candidateCount}`,
    );
  }

  let voteKeysCandidateCount = null;
  if (options.voteKeysBundlePath) {
    const voteKeysBundle = await fs.readFile(path.resolve(options.voteKeysBundlePath));
    voteKeysCandidateCount = buildGroth16ArtifactIntegrity({
      candidateCount,
      voteKeysBundle,
      verifierSource,
    }).voteKeysCandidateCount;
  }

  console.log(
    `[deploy] Verifier preflight OK (nPub=${verifierPublicInputCount}, expected=${expectedVerifierPublicInputCount}${voteKeysCandidateCount === null ? "" : `, vote-keys K=${voteKeysCandidateCount}`})`,
  );

  return {
    verifierPublicInputCount,
    voteKeysCandidateCount,
  };
}

function compileGeneratedVerifier(source) {
  const input = {
    language: "Solidity",
    sources: {
      "GeneratedGroth16Verifier.sol": { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      outputSelection: {
        "*": {
          "*": ["abi", "evm.bytecode"],
        },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = output.errors ?? [];
  const hardErrors = errors.filter((entry) => entry.severity === "error");
  if (hardErrors.length > 0) {
    throw new Error(hardErrors.map((entry) => entry.formattedMessage).join("\n\n"));
  }

  const contract = output.contracts["GeneratedGroth16Verifier.sol"].Groth16Verifier;
  return {
    abi: contract.abi,
    bytecode: `0x${contract.evm.bytecode.object}`,
  };
}

async function deployVerifier(ethers, deployer, options) {
  if (options.mockVerifier) {
    const MockGroth16Verifier = await ethers.getContractFactory("MockGroth16Verifier", deployer);
    const contract = await MockGroth16Verifier.deploy(5 + 4 * options.candidateCount, options.mockAccept);
    await contract.waitForDeployment();
    return {
      contract,
      kind: "mock",
    };
  }

  const verifierSourcePath = path.resolve(requireValue(options.verifierSource, "verifier source path"));
  const verifierSource = await fs.readFile(verifierSourcePath, "utf8");
  const artifact = compileGeneratedVerifier(verifierSource);
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, deployer);
  const contract = await factory.deploy();
  await contract.waitForDeployment();

  return {
    contract,
    kind: "generated",
    verifierSourcePath,
  };
}

function extractScriptArgs(argv) {
  const ddIndex = argv.indexOf("--");
  if (ddIndex !== -1) {
    return argv.slice(ddIndex + 1);
  }

  // When launched via `hardhat run`, Hardhat v3 injects its own arguments
  // (e.g. "run", "scripts/deploy.js", "--network", "localhost") into
  // process.argv.  Strip everything that looks like a Hardhat builtin so
  // that parseArgs only sees the deploy-specific flags.
  const hardhatFlags = new Set([
    "run",
    "--network",
    "--config",
    "--build-profile",
    "--no-compile",
    "--show-stack-traces",
    "--coverage",
    "--gas-stats",
  ]);
  const cleaned = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (hardhatFlags.has(arg)) {
      // Flags that take a value: skip the next token too.
      if (["--network", "--config", "--build-profile"].includes(arg)) {
        i++;
      }
      continue;
    }
    // Skip the positional script path that Hardhat passes (*.js / *.ts).
    if (/\bscripts\/.*\.[jt]s$/.test(arg)) {
      continue;
    }
    cleaned.push(arg);
  }
  return cleaned;
}

async function main() {
  const options = parseArgs(extractScriptArgs(process.argv.slice(2)));
  const candidateCount = Number.isInteger(options.candidateCount) && options.candidateCount > 0
    ? options.candidateCount
    : Number.NaN;
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error("candidate count must be a positive integer");
  }
  if (!Number.isInteger(options.threshold) || options.threshold < 1) {
    throw new Error("threshold must be a positive integer");
  }

  const { ethers } = await network.connect();
  const signers = await ethers.getSigners();
  if (signers.length === 0) {
    throw new Error(
      "No deployer signer available. Configure DEPLOYER_PRIVATE_KEY or use a network that exposes unlocked accounts.",
    );
  }

  const [deployer] = signers;
  const owner = options.owner ? parseAddress(options.owner, "owner") : deployer.address;
  const electionId = parseUint256(options.electionId, "election id");
  const merkleRoot = parseUint256(options.merkleRoot, "merkle root");
  const snapshotHash = parseBytes32(options.snapshotHash, "snapshot hash");
  const tallyPublicKey = parseTallyPublicKey(options.tallyPublicKey);
  const votingStartsAt = parseTimestamp(options.votingStartsAt, "voting start");
  const votingEndsAt = parseTimestamp(options.votingEndsAt, "voting end");
  const authorities = options.authorities.length > 0 ? options.authorities : [deployer.address];

  if (options.threshold > authorities.length) {
    throw new Error("threshold cannot be greater than the number of authorities");
  }

  const verifierPreflight = await preflightVerifierArtifacts(options, candidateCount);

  const verifier = await deployVerifier(ethers, deployer, {
    ...options,
    candidateCount,
  });

  const VotingContract = await ethers.getContractFactory("VotingContract", deployer);
  const votingContract = await VotingContract.deploy(
    owner,
    await verifier.contract.getAddress(),
    electionId,
    merkleRoot,
    snapshotHash,
    BigInt(candidateCount),
    tallyPublicKey.x,
    tallyPublicKey.y,
    votingStartsAt,
    votingEndsAt,
    BigInt(options.threshold),
    authorities,
  );
  await votingContract.waitForDeployment();

  const networkInfo = await deployer.provider.getNetwork();
  const deployment = {
    chainId: networkInfo.chainId.toString(),
    deployer: await deployer.getAddress(),
    verifierKind: verifier.kind,
    verifierAddress: await verifier.contract.getAddress(),
    votingContractAddress: await votingContract.getAddress(),
    owner,
    electionId: electionId.toString(),
    merkleRoot: merkleRoot.toString(),
    snapshotHash,
    candidateCount,
    votingStartsAt: votingStartsAt.toString(),
    votingEndsAt: votingEndsAt.toString(),
    threshold: options.threshold,
    authorities,
    tallyPublicKey: tallyPublicKey.hex,
    verifierSourcePath: verifier.verifierSourcePath ?? null,
    verifierPublicInputCount: verifierPreflight?.verifierPublicInputCount ?? null,
    voteKeysCandidateCount: verifierPreflight?.voteKeysCandidateCount ?? null,
  };

  if (options.output) {
    const outputPath = path.resolve(options.output);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, `${JSON.stringify(deployment, null, 2)}\n`, "utf8");
  }

  console.log(JSON.stringify(deployment, null, 2));
}

await main();

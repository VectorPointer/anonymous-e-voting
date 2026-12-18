import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect } from "chai";
import { network } from "hardhat";
import solc from "solc";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const { ethers } = await network.connect();

const CRYPTO_CORE_DIR = path.join(__dirname, "..", "crypto-core");
const CRYPTO_CORE_PKG_DIR = path.join(CRYPTO_CORE_DIR, "pkg", "node");
const CRYPTO_CORE_PKG_ENTRY = path.join(CRYPTO_CORE_PKG_DIR, "crypto_core.js");
const LOCAL_WASM_BINDGEN_BIN = "/tmp/wasm-bindgen-cli/bin";

const FR_BYTES = 32;
const PROOF_SCALARS_BYTES = 5 * FR_BYTES;

function buildCryptoCoreNodePackage() {
  const env = { ...process.env };
  const localWasmBindgen = path.join(LOCAL_WASM_BINDGEN_BIN, "wasm-bindgen");
  if (fs.existsSync(localWasmBindgen)) {
    env.PATH = `${LOCAL_WASM_BINDGEN_BIN}:${env.PATH ?? ""}`;
  }

  const result = spawnSync(
    "wasm-pack",
    ["build", "--dev", "--target", "nodejs", "--out-dir", "pkg/node"],
    {
      cwd: CRYPTO_CORE_DIR,
      env,
      encoding: "utf8",
    },
  );

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  if (result.status === 0) {
    return;
  }

  const combinedOutput = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const error = new Error(
    "No se pudo construir crypto-core para Node. Asegurate de tener instalados `wasm-pack` y `wasm-bindgen-cli`, y luego vuelve a ejecutar el test.",
    { cause: result.error },
  );

  if (
    result.error?.code === "ENOENT" ||
    /wasm-bindgen/i.test(combinedOutput) ||
    /cargo install wasm-bindgen/i.test(combinedOutput)
  ) {
    error.code = "missing_wasm_build_tooling";
  }

  throw error;
}

function loadCryptoCore() {
  buildCryptoCoreNodePackage();
  delete require.cache[require.resolve(CRYPTO_CORE_PKG_ENTRY)];
  return require(CRYPTO_CORE_PKG_ENTRY);
}

function uint256ToLeBytes(value) {
  const out = new Uint8Array(FR_BYTES);
  let current = BigInt(value);
  for (let index = 0; index < FR_BYTES; index++) {
    out[index] = Number(current & 0xffn);
    current >>= 8n;
  }
  if (current !== 0n) {
    throw new Error("uint256 does not fit in 32 bytes");
  }
  return out;
}

function leBytesToBigInt(bytes) {
  let value = 0n;
  for (let index = bytes.length - 1; index >= 0; index--) {
    value = (value << 8n) | BigInt(bytes[index]);
  }
  return value;
}

function frBytesFromU64(value) {
  return uint256ToLeBytes(BigInt(value));
}

function splitTallyKeyPair(bytes) {
  const keyPair = Uint8Array.from(bytes);
  return {
    secretKey: keyPair.slice(0, FR_BYTES),
    publicKey: keyPair.slice(FR_BYTES),
    publicKeyX: leBytesToBigInt(keyPair.slice(FR_BYTES, 2 * FR_BYTES)),
    publicKeyY: leBytesToBigInt(keyPair.slice(2 * FR_BYTES, 3 * FR_BYTES)),
  };
}

function decodeU64Le(bytes) {
  const values = [];
  for (let offset = 0; offset < bytes.length; offset += 8) {
    const chunk = Uint8Array.from(bytes.slice(offset, offset + 8));
    values.push(Number(leBytesToBigInt(chunk)));
  }
  return values;
}

function compileVerifier(source) {
  const input = {
    language: "Solidity",
    sources: {
      "GeneratedGroth16Verifier.sol": { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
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

async function deployGeneratedVerifier(owner, verifierSource) {
  const artifact = compileVerifier(verifierSource);
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, owner);
  return factory.deploy();
}

async function readCiphertextsFlat(contract, candidateCount) {
  const out = [];
  for (let candidate = 0; candidate < candidateCount; candidate++) {
    const [rx, ry, cx, cy] = await contract.getCiphertext(candidate);
    out.push(...uint256ToLeBytes(rx));
    out.push(...uint256ToLeBytes(ry));
    out.push(...uint256ToLeBytes(cx));
    out.push(...uint256ToLeBytes(cy));
  }
  return Uint8Array.from(out);
}

describe("VotingContract – integrationApi", function () {
  this.timeout(0);

  let fixture;

  before(async function () {
    let core;
    try {
      core = loadCryptoCore();
    } catch (error) {
      if (error.code === "missing_wasm_build_tooling") {
        console.warn(
          "Skipping integrationApi: faltan `wasm-pack`/`wasm-bindgen-cli` o no se pueden instalar en este entorno.",
        );
        this.skip();
        return;
      }
      throw error;
    }

    const tally = new core.Tally();

    const tallyKeyPair = splitTallyKeyPair(tally.generateKeyPair());
    const voteKeysBundle = Uint8Array.from(core.VoteSetup.create(tallyKeyPair.publicKey));
    const candidateCount = voteKeysBundle[0];
    const votesPerVoter = core.VoteSetup.votesPerVoter();

    const ballot = new Uint8Array(candidateCount);
    for (let index = 0; index < votesPerVoter; index++) {
      ballot[index] = 1;
    }

    const initialIdentity = core.Identity.create();
    expect(typeof initialIdentity.secretKey).to.equal("undefined");
    const sealedIdentity = Uint8Array.from(
      initialIdentity.seal("correct horse battery staple"),
    );
    expect(() =>
      core.Identity.fromEncrypted(sealedIdentity, "wrong passphrase"),
    ).to.throw();
    const identity = core.Identity.fromEncrypted(
      sealedIdentity,
      "correct horse battery staple",
    );
    const voteIdBytes = frBytesFromU64(1);
    const electionCommitment = Uint8Array.from(identity.commitmentForElection(voteIdBytes));

    const census = core.Census.create(electionCommitment);
    const merklePath = census.getPath(0);
    const electionPackage = core.ElectionPackage.create(
      voteIdBytes,
      merklePath,
      voteKeysBundle,
    );
    const merkleRootBytes = Uint8Array.from(census.root());

    const votePacket = core.Vote.prove(identity, ballot, electionPackage);
    const voteProofBundle = Uint8Array.from(votePacket.bundle());

    expect(core.Vote.verify(votePacket, electionPackage)).to.equal(true);

    const publicInputsBytes = Uint8Array.from(votePacket.publicInputs());
    const contractCall = JSON.parse(votePacket.exportContractCall());
    const verifierSource = Buffer.from(core.Contract.generateVerifier(voteKeysBundle)).toString("utf8");

    fixture = {
      core,
      tally,
      tallySecretKey: tallyKeyPair.secretKey,
      tallyPublicKeyX: tallyKeyPair.publicKeyX,
      tallyPublicKeyY: tallyKeyPair.publicKeyY,
      candidateCount,
      ballot: Array.from(ballot),
      electionId: leBytesToBigInt(voteIdBytes),
      merkleRoot: leBytesToBigInt(merkleRootBytes),
      publicInputsBytes,
      publicInputs: contractCall.publicInputs.map((value) => BigInt(value)),
      proof: {
        A: {
          X: BigInt(contractCall.proof.A[0]),
          Y: BigInt(contractCall.proof.A[1]),
        },
        B: {
          X: contractCall.proof.B[0].map((value) => BigInt(value)),
          Y: contractCall.proof.B[1].map((value) => BigInt(value)),
        },
        C: {
          X: BigInt(contractCall.proof.C[0]),
          Y: BigInt(contractCall.proof.C[1]),
        },
      },
      verifierSource,
    };
  });

  async function deployVotingContract() {
    const [owner, authority] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const verifier = await deployGeneratedVerifier(owner, fixture.verifierSource);
    let verifierAccepted;
    try {
      verifierAccepted = await verifier.verify(fixture.publicInputs, fixture.proof);
    } catch (error) {
      throw new Error(
        `El verifier generado revirtio antes de castVote: ${error.shortMessage ?? error.message}`,
        { cause: error },
      );
    }
    expect(verifierAccepted).to.equal(true);

    const VotingContract = await ethers.getContractFactory("VotingContract");
    const contract = await VotingContract.deploy(
      owner.address,
      await verifier.getAddress(),
      fixture.electionId,
      fixture.merkleRoot,
      ethers.id("integration-snapshot"),
      fixture.candidateCount,
      fixture.tallyPublicKeyX,
      fixture.tallyPublicKeyY,
      BigInt(Number(latest.timestamp) - 60),
      BigInt(Number(latest.timestamp) + 3600),
      1n,
      [authority.address],
    );

    return { contract, owner, authority };
  }

  it("casts a real vote generated with crypto-core and decrypts the on-chain tally off-chain", async () => {
    const { contract, authority } = await deployVotingContract();
    const txOverrides = { gasLimit: 16_000_000n };

    await expect(
      contract.connect(authority).castVote(fixture.publicInputs, fixture.proof, txOverrides),
    )
      .to.emit(contract, "VoteCast");

    const ciphertextsFlat = await readCiphertextsFlat(contract, fixture.candidateCount);
    expect(Buffer.from(ciphertextsFlat)).to.deep.equal(
      Buffer.from(fixture.publicInputsBytes.slice(PROOF_SCALARS_BYTES)),
    );

    const decryptedCounts = decodeU64Le(
      fixture.tally.decrypt(ciphertextsFlat, fixture.tallySecretKey, 1),
    );

    expect(decryptedCounts).to.deep.equal(fixture.ballot);
  });

  it("rejects reusing the same real nullifier", async () => {
    const { contract, authority } = await deployVotingContract();
    const txOverrides = { gasLimit: 16_000_000n };

    await contract.connect(authority).castVote(fixture.publicInputs, fixture.proof, txOverrides);
    await expect(
      contract.connect(authority).castVote(fixture.publicInputs, fixture.proof, txOverrides),
    ).to.be.revertedWith("duplicate nullifier");
  });
});

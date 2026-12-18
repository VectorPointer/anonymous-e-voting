import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.connect();

const BJJ_P = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const BJJ_GX = 19698561148652590122159747500897617769866003486955115824547446575314762165298n;
const BJJ_GY = 19298250018296453272277890825869354524455968081175474282777126169995084727839n;
const BJJ_ID_X = 0n;
const BJJ_ID_Y = 1n;
const BJJ_NEG_ID_Y = BJJ_P - 1n;
const BJJ_L = 2736030358979909402780800718157159386076813972158567259200215660948447373041n;
const BJJ_TORSION_X = 0n;
const BJJ_TORSION_Y = BJJ_NEG_ID_Y;

function dummyProof() {
  return {
    A: { X: 0n, Y: 0n },
    B: { X: [0n, 0n], Y: [0n, 0n] },
    C: { X: 0n, Y: 0n },
  };
}

function baseInputs(k) {
  return Array(5 + 4 * k).fill(1n);
}

function buildVoteInputs(
  k,
  {
    merkleRoot = 42n,
    nullifier = 1n,
    electionId = 1n,
    tallyPkX = BJJ_GX,
    tallyPkY = BJJ_GY,
    rx = BJJ_ID_X,
    ry = BJJ_ID_Y,
    cx = BJJ_ID_X,
    cy = BJJ_ID_Y,
  } = {},
) {
  const inputs = baseInputs(k);
  inputs[0] = tallyPkX;
  inputs[1] = tallyPkY;
  inputs[2] = merkleRoot;
  inputs[3] = nullifier;
  inputs[4] = electionId;
  for (let j = 0; j < k; j++) {
    inputs[5 + 4 * j] = rx;
    inputs[5 + 4 * j + 1] = ry;
    inputs[5 + 4 * j + 2] = cx;
    inputs[5 + 4 * j + 3] = cy;
  }
  return inputs;
}

async function setTimestamp(timestamp) {
  await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
  await ethers.provider.send("evm_mine", []);
}

async function deploy({
  k = 4,
  accept = true,
  threshold = 2,
  auths,
  startsInSeconds = -60,
  endsInSeconds = 3600,
} = {}) {
  const [owner, alice, bob, carol, dave] = await ethers.getSigners();
  const latest = await ethers.provider.getBlock("latest");
  const startsAt = Number(latest.timestamp) + startsInSeconds;
  const endsAt = Number(latest.timestamp) + endsInSeconds;

  const Mock = await ethers.getContractFactory("MockGroth16Verifier");
  const mock = await Mock.deploy(5 + 4 * k, accept);

  const authorities = auths ?? [alice.address, bob.address, carol.address];
  const snapshotHash = ethers.id(`snapshot-${k}-${threshold}`);

  const Voting = await ethers.getContractFactory("VotingContract");
  const contract = await Voting.deploy(
    owner.address,
    await mock.getAddress(),
    1n,
    42n,
    snapshotHash,
    BigInt(k),
    BJJ_GX,
    BJJ_GY,
    BigInt(startsAt),
    BigInt(endsAt),
    BigInt(threshold),
    authorities,
  );

  return { contract, mock, owner, alice, bob, carol, dave, startsAt, endsAt, snapshotHash };
}

async function closeVoting(deployment) {
  await setTimestamp(deployment.endsAt + 1);
}

describe("VotingContract – Deployment", () => {
  it("reverts if owner is the zero address", async () => {
    const [, alice, bob] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(21n, true);
    const Voting = await ethers.getContractFactory("VotingContract");

    await expect(
      Voting.deploy(
        ethers.ZeroAddress,
        await mock.getAddress(),
        1n,
        42n,
        ethers.id("snapshot"),
        4n,
        BJJ_GX,
        BJJ_GY,
        BigInt(Number(latest.timestamp) + 60),
        BigInt(Number(latest.timestamp) + 3600),
        1n,
        [alice.address, bob.address],
      ),
    ).to.be.revertedWith("owner is zero address");
  });

  it("reverts if snapshot hash is zero", async () => {
    const [, alice, bob] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(21n, true);
    const Voting = await ethers.getContractFactory("VotingContract");

    await expect(
      Voting.deploy(
        alice.address,
        await mock.getAddress(),
        1n,
        42n,
        ethers.ZeroHash,
        4n,
        BJJ_GX,
        BJJ_GY,
        BigInt(Number(latest.timestamp) + 60),
        BigInt(Number(latest.timestamp) + 3600),
        1n,
        [alice.address, bob.address],
      ),
    ).to.be.revertedWith("snapshot hash is zero");
  });

  it("reverts if voting window is invalid", async () => {
    const [, alice, bob] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(21n, true);
    const Voting = await ethers.getContractFactory("VotingContract");

    await expect(
      Voting.deploy(
        alice.address,
        await mock.getAddress(),
        1n,
        42n,
        ethers.id("snapshot"),
        4n,
        BJJ_GX,
        BJJ_GY,
        BigInt(Number(latest.timestamp) + 3600),
        BigInt(Number(latest.timestamp) + 60),
        1n,
        [alice.address, bob.address],
      ),
    ).to.be.revertedWith("invalid voting window");
  });

  it("reverts if verifier/k mismatch", async () => {
    const [, alice, bob] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(21n, true);
    const Voting = await ethers.getContractFactory("VotingContract");

    await expect(
      Voting.deploy(
        alice.address,
        await mock.getAddress(),
        1n,
        42n,
        ethers.id("snapshot"),
        3n,
        BJJ_GX,
        BJJ_GY,
        BigInt(Number(latest.timestamp) + 60),
        BigInt(Number(latest.timestamp) + 3600),
        1n,
        [alice.address, bob.address],
      ),
    ).to.be.revertedWith("verifier/k mismatch: rerun generate_vote_verifier_contract");
  });

  it("reverts if tally public key is the identity point", async () => {
    const [, alice, bob] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(21n, true);
    const Voting = await ethers.getContractFactory("VotingContract");

    await expect(
      Voting.deploy(
        alice.address,
        await mock.getAddress(),
        1n,
        42n,
        ethers.id("snapshot"),
        4n,
        BJJ_ID_X,
        BJJ_ID_Y,
        BigInt(Number(latest.timestamp) + 60),
        BigInt(Number(latest.timestamp) + 3600),
        1n,
        [alice.address, bob.address],
      ),
    ).to.be.revertedWith("tally public key is identity");
  });

  it("reverts if tally public key is on-curve but outside the prime-order subgroup", async () => {
    const [, alice, bob] = await ethers.getSigners();
    const latest = await ethers.provider.getBlock("latest");
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(21n, true);
    const Voting = await ethers.getContractFactory("VotingContract");

    await expect(
      Voting.deploy(
        alice.address,
        await mock.getAddress(),
        1n,
        42n,
        ethers.id("snapshot"),
        4n,
        BJJ_TORSION_X,
        BJJ_TORSION_Y,
        BigInt(Number(latest.timestamp) + 60),
        BigInt(Number(latest.timestamp) + 3600),
        1n,
        [alice.address, bob.address],
      ),
    ).to.be.revertedWith("tally public key not in prime-order subgroup");
  });

  it("deploys with snapshot hash and voting window", async () => {
    const deployment = await deploy();
    expect(await deployment.contract.owner()).to.equal(deployment.owner.address);
    expect(await deployment.contract.snapshotHash()).to.equal(deployment.snapshotHash);
    expect(await deployment.contract.expectedPublicInputCount()).to.equal(21n);
  });
});

describe("VotingContract – castVote", () => {
  it("emits VoteCast on a valid vote", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, { nullifier: 777n });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.emit(contract, "VoteCast")
      .withArgs(777n, 1n);
  });

  it("rejects voting before the configured start", async () => {
    const { contract, alice } = await deploy({ startsInSeconds: 120, endsInSeconds: 3600 });
    const inputs = buildVoteInputs(4);
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("voting not started");
  });

  it("rejects voting after the configured end", async () => {
    const deployment = await deploy({ startsInSeconds: -3600, endsInSeconds: -10 });
    const inputs = buildVoteInputs(4);
    await expect(deployment.contract.connect(deployment.alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("voting ended");
  });

  it("rejects a wrong Merkle root", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, { merkleRoot: 999n });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("wrong merkle root");
  });

  it("rejects a wrong election id", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, { electionId: 999n });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("wrong election id");
  });

  it("rejects a wrong tally key", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, { tallyPkX: BJJ_ID_X, tallyPkY: BJJ_ID_Y });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("wrong tally key");
  });

  it("rejects a duplicate nullifier", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, { nullifier: 55n });
    await contract.connect(alice).castVote(inputs, dummyProof());
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("duplicate nullifier");
  });

  it("rejects an invalid ZK proof", async () => {
    const { contract, alice } = await deploy({ accept: false });
    const inputs = buildVoteInputs(4);
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("invalid proof");
  });

  it("rejects vote points outside the curve field", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, {
      rx: BJJ_P,
      ry: BJJ_NEG_ID_Y,
    });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("vote R not on BJJ curve");
  });

  it("rejects vote randomization points outside the prime-order subgroup", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, {
      rx: BJJ_TORSION_X,
      ry: BJJ_TORSION_Y,
    });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("vote R not in prime-order subgroup");
  });

  it("rejects vote masked points outside the prime-order subgroup", async () => {
    const { contract, alice } = await deploy();
    const inputs = buildVoteInputs(4, {
      cx: BJJ_TORSION_X,
      cy: BJJ_TORSION_Y,
    });
    await expect(contract.connect(alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("vote C not in prime-order subgroup");
  });

  it("rejects a vote after finalization", async () => {
    const deployment = await deploy({ k: 1, threshold: 1 });
    await closeVoting(deployment);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, [BJJ_GX], [BJJ_GY]);
    await deployment.contract.connect(deployment.owner).finalizeTally([0], [1n]);

    const inputs = buildVoteInputs(1, { nullifier: 999n });
    await expect(deployment.contract.connect(deployment.alice).castVote(inputs, dummyProof()))
      .to.be.revertedWith("election finalized");
  });
});

describe("VotingContract – submitPartialDecrypt", () => {
  it("accepts valid points from a registered authority after voting closes", async () => {
    const deployment = await deploy();
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await expect(deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy))
      .to.emit(deployment.contract, "PartialDecryptionSubmitted")
      .withArgs(0n);
  });

  it("rejects shares while voting is still open", async () => {
    const deployment = await deploy();
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await expect(deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy))
      .to.be.revertedWith("voting still open");
  });

  it("rejects off-curve points", async () => {
    const deployment = await deploy();
    await closeVoting(deployment);
    const Dx = Array(4).fill(1n);
    const Dy = Array(4).fill(1n);
    await expect(deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy))
      .to.be.revertedWith("partial decrypt point not on BJJ curve");
  });

  it("rejects on-curve points outside the prime-order subgroup", async () => {
    const deployment = await deploy();
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_TORSION_X);
    const Dy = Array(4).fill(BJJ_TORSION_Y);
    await expect(deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy))
      .to.be.revertedWith("partial decrypt point not in prime-order subgroup");
  });

  it("rejects submission from an unauthorised address", async () => {
    const deployment = await deploy();
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await expect(deployment.contract.connect(deployment.dave).submitPartialDecrypt(0, Dx, Dy))
      .to.be.revertedWith("not authorized");
  });

  it("rejects a double submission from the same authority", async () => {
    const deployment = await deploy();
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);
    await expect(deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy))
      .to.be.revertedWith("already submitted");
  });

  it("rejects wrong array length", async () => {
    const deployment = await deploy();
    await closeVoting(deployment);
    const Dx = Array(3).fill(BJJ_GX);
    const Dy = Array(3).fill(BJJ_GY);
    await expect(deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy))
      .to.be.revertedWith("wrong length");
  });
});

describe("VotingContract – finalizeTally", () => {
  it("reverts when duplicate authority indices are passed", async () => {
    const deployment = await deploy({ threshold: 2 });
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);

    await expect(
      deployment.contract.connect(deployment.owner).finalizeTally([0, 0], [1n, 1n]),
    ).to.be.revertedWith("duplicate authority index");
  });

  it("reverts if below threshold", async () => {
    const deployment = await deploy({ threshold: 2 });
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);

    await expect(
      deployment.contract.connect(deployment.owner).finalizeTally([0], [1n]),
    ).to.be.revertedWith("below threshold");
  });

  it("reverts if called by non-owner", async () => {
    const deployment = await deploy({ threshold: 1 });
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);

    await expect(
      deployment.contract.connect(deployment.alice).finalizeTally([0], [1n]),
    ).to.be.revertedWith("only owner");
  });

  it("reverts if a referenced share was not submitted", async () => {
    const deployment = await deploy({ threshold: 1 });
    await closeVoting(deployment);

    await expect(
      deployment.contract.connect(deployment.owner).finalizeTally([0], [1n]),
    ).to.be.revertedWith("share not submitted");
  });

  it("emits TallyFinalized after successful finalization", async () => {
    const deployment = await deploy({ threshold: 1 });
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);

    await expect(
      deployment.contract.connect(deployment.owner).finalizeTally([0], [1n]),
    ).to.emit(deployment.contract, "TallyFinalized");
  });

  it("reverts if a Lagrange coefficient is outside the Baby JubJub scalar field", async () => {
    const deployment = await deploy({ threshold: 1 });
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);

    await expect(
      deployment.contract.connect(deployment.owner).finalizeTally([0], [BJJ_L]),
    ).to.be.revertedWith("lagrange coeff out of range");
  });

  it("sets finalized = true after finalization", async () => {
    const deployment = await deploy({ threshold: 1 });
    await closeVoting(deployment);
    const Dx = Array(4).fill(BJJ_GX);
    const Dy = Array(4).fill(BJJ_GY);
    await deployment.contract.connect(deployment.alice).submitPartialDecrypt(0, Dx, Dy);
    await deployment.contract.connect(deployment.owner).finalizeTally([0], [1n]);
    expect(await deployment.contract.finalized()).to.be.true;
  });

});

describe("VotingContract – view helpers", () => {
  it("getCiphertext returns identity for each candidate before any votes", async () => {
    const { contract } = await deploy();
    const [Rx, Ry, Cx, Cy] = await contract.getCiphertext(0);
    expect(Rx).to.equal(BJJ_ID_X);
    expect(Ry).to.equal(BJJ_ID_Y);
    expect(Cx).to.equal(BJJ_ID_X);
    expect(Cy).to.equal(BJJ_ID_Y);
  });

  it("getMessagePoint reverts before finalization", async () => {
    const { contract } = await deploy();
    await expect(contract.getMessagePoint(0)).to.be.revertedWith("not finalized");
  });

  it("getCiphertext rejects out-of-range candidate indices", async () => {
    const { contract } = await deploy();
    await expect(contract.getCiphertext(999)).to.be.revertedWith("candidate index out of range");
  });

  it("getAllMessagePoints reverts before finalization", async () => {
    const { contract } = await deploy();
    await expect(contract.getAllMessagePoints()).to.be.revertedWith("not finalized");
  });

  it("currentPhase reflects the configured window", async () => {
    const deployment = await deploy({ startsInSeconds: 120, endsInSeconds: 3600 });
    expect(await deployment.contract.currentPhase()).to.equal(0n);

    await setTimestamp(deployment.startsAt + 1);
    expect(await deployment.contract.currentPhase()).to.equal(1n);

    await setTimestamp(deployment.endsAt + 1);
    expect(await deployment.contract.currentPhase()).to.equal(2n);
  });
});

describe("MockGroth16Verifier", () => {
  it("returns nPub correctly", async () => {
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(19n, true);
    expect(await mock.nPub()).to.equal(19n);
  });

  it("accepts when shouldAccept = true", async () => {
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(2n, true);
    expect(await mock.verify([1n, 2n], dummyProof())).to.be.true;
  });

  it("rejects when shouldAccept = false", async () => {
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(2n, false);
    expect(await mock.verify([1n, 2n], dummyProof())).to.be.false;
  });

  it("reverts on wrong input length", async () => {
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(3n, true);
    await expect(mock.verify([1n, 2n], dummyProof())).to.be.revertedWith("wrong input length");
  });

  it("setShouldAccept flips behaviour", async () => {
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(1n, true);
    expect(await mock.verify([1n], dummyProof())).to.be.true;
    await mock.setShouldAccept(false);
    expect(await mock.verify([1n], dummyProof())).to.be.false;
  });

  it("reverts when configured to bubble verifier failures", async () => {
    const Mock = await ethers.getContractFactory("MockGroth16Verifier");
    const mock = await Mock.deploy(1n, true);
    await mock.setShouldRevert(true);
    await expect(mock.verify([1n], dummyProof())).to.be.revertedWith("MOCK_GROTH16_REVERT");
  });
});

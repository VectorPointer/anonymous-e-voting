// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./BJJ.sol";
import "./IGroth16Verifier.sol";

contract VotingContract {
    using BJJ for BJJ.Point;

    enum Phase {
        Pending,
        VotingOpen,
        VotingClosed,
        TallyFinalized
    }

    struct ElGamalCt {
        BJJ.Point R;
        BJJ.Point C;
    }

    struct PartialDecrypt {
        BJJ.Point[] shares;
        bool submitted;
    }

    address public immutable owner;
    address public immutable verifier;
    uint256 public immutable protocolElectionId;
    uint256 public immutable merkleRoot;
    bytes32 public immutable snapshotHash;
    uint256 public immutable k;
    uint64 public immutable votingStartsAt;
    uint64 public immutable votingEndsAt;
    uint256 public immutable threshold;
    uint256 public immutable numAuth;

    uint256 public voteCount;
    uint256 public partialCount;
    bool public finalized;
    BJJ.Point public tallyPk;

    mapping(uint256 => address) public authorities;
    mapping(uint256 => bool) public nullifiers;

    ElGamalCt[] private tally;
    mapping(uint256 => PartialDecrypt) private partials;
    BJJ.Point[] private messagePoints;

    event VoteCast(uint256 indexed nullifier, uint256 protocolElectionId);
    event PartialDecryptionSubmitted(uint256 indexed authorityIndex);
    event TallyFinalized(uint256 timestamp);

    modifier onlyOwner() {
        require(msg.sender == owner, "only owner");
        _;
    }

    modifier onlyWhileVotingOpen() {
        require(!finalized, "election finalized");
        require(block.timestamp >= votingStartsAt, "voting not started");
        require(block.timestamp <= votingEndsAt, "voting ended");
        _;
    }

    modifier onlyAfterVotingClosed() {
        require(!finalized, "already finalized");
        require(block.timestamp > votingEndsAt, "voting still open");
        _;
    }

    function _requirePrimeSubgroupPoint(
        BJJ.Point memory point,
        string memory onCurveError,
        string memory subgroupError
    ) private view {
        require(BJJ.isOnCurve(point), onCurveError);
        require(
            BJJ.isInPrimeSubgroupAssumingOnCurve(point),
            subgroupError
        );
    }

    constructor(
        address initialOwner,
        address verifierAddress,
        uint256 protocolElectionId_,
        uint256 merkleRoot_,
        bytes32 snapshotHash_,
        uint256 candidateCount_,
        uint256 tallyPkX_,
        uint256 tallyPkY_,
        uint64 votingStartsAt_,
        uint64 votingEndsAt_,
        uint256 threshold_,
        address[] memory authorities_
    ) {
        require(initialOwner != address(0), "owner is zero address");
        require(verifierAddress != address(0), "verifier is zero address");
        require(protocolElectionId_ != 0, "protocol election id is zero");
        require(merkleRoot_ != 0, "merkle root is zero");
        require(snapshotHash_ != bytes32(0), "snapshot hash is zero");
        require(candidateCount_ > 0, "k must be > 0");
        require(votingStartsAt_ < votingEndsAt_, "invalid voting window");
        require(
            threshold_ > 0 && threshold_ <= authorities_.length,
            "invalid threshold"
        );

        BJJ.Point memory tallyPublicKey = BJJ.Point(tallyPkX_, tallyPkY_);
        _requirePrimeSubgroupPoint(
            tallyPublicKey,
            "tally public key not on BJJ curve",
            "tally public key not in prime-order subgroup"
        );
        require(!BJJ.isIdentity(tallyPublicKey), "tally public key is identity");

        uint256 expectedInputs = 5 + 4 * candidateCount_;
        require(
            IGroth16Verifier(verifierAddress).nPub() == expectedInputs,
            "verifier/k mismatch: rerun generate_vote_verifier_contract"
        );

        for (uint256 i = 0; i < authorities_.length; i++) {
            require(authorities_[i] != address(0), "authority is zero address");
            for (uint256 j = 0; j < i; j++) {
                require(authorities_[i] != authorities_[j], "duplicate authority address");
            }
        }

        owner = initialOwner;
        verifier = verifierAddress;
        protocolElectionId = protocolElectionId_;
        merkleRoot = merkleRoot_;
        snapshotHash = snapshotHash_;
        k = candidateCount_;
        tallyPk = tallyPublicKey;
        votingStartsAt = votingStartsAt_;
        votingEndsAt = votingEndsAt_;
        threshold = threshold_;
        numAuth = authorities_.length;

        for (uint256 i = 0; i < authorities_.length; i++) {
            authorities[i] = authorities_[i];
        }

        for (uint256 j = 0; j < candidateCount_; j++) {
            tally.push(ElGamalCt({R: BJJ.identity(), C: BJJ.identity()}));
        }
    }

    function currentPhase() external view returns (Phase) {
        return _currentPhase();
    }

    function isVotingOpen() external view returns (bool) {
        return _currentPhase() == Phase.VotingOpen;
    }

    function expectedPublicInputCount() external view returns (uint256) {
        return 5 + 4 * k;
    }

    function castVote(
        uint256[] calldata publicInputs,
        IGroth16Verifier.Proof calldata proof
    ) external onlyWhileVotingOpen {
        require(publicInputs.length == 5 + 4 * k, "wrong input count");

        require(
            publicInputs[0] == tallyPk.x && publicInputs[1] == tallyPk.y,
            "wrong tally key"
        );

        uint256 root = publicInputs[2];
        uint256 nullifier = publicInputs[3];
        uint256 publicProtocolElectionId = publicInputs[4];

        require(root == merkleRoot, "wrong merkle root");
        require(publicProtocolElectionId == protocolElectionId, "wrong protocol election id");
        require(!nullifiers[nullifier], "duplicate nullifier");
        require(
            IGroth16Verifier(verifier).verify(publicInputs, proof),
            "invalid proof"
        );

        nullifiers[nullifier] = true;
        voteCount++;

        // R and C come straight from public inputs of an already-verified
        // Groth16 proof — the circuit constrains them to be valid BJJ
        // points in the prime-order subgroup, so we skip the on-chain
        // re-check (a single `scalarMul(_, L)` would OOG the tx).
        for (uint256 j = 0; j < k; j++) {
            uint256 base = 5 + 4 * j;
            tally[j].R = BJJ.add(tally[j].R, BJJ.Point(publicInputs[base], publicInputs[base + 1]));
            tally[j].C = BJJ.add(tally[j].C, BJJ.Point(publicInputs[base + 2], publicInputs[base + 3]));
        }

        emit VoteCast(nullifier, publicProtocolElectionId);
    }

    function submitPartialDecrypt(
        uint256 authIndex,
        uint256[] calldata Dx,
        uint256[] calldata Dy
    ) external onlyAfterVotingClosed {
        require(authIndex < numAuth, "bad authority index");
        require(msg.sender == authorities[authIndex], "not authorized");
        require(!partials[authIndex].submitted, "already submitted");
        require(Dx.length == k && Dy.length == k, "wrong length");

        partials[authIndex].submitted = true;
        for (uint256 j = 0; j < k; j++) {
            BJJ.Point memory pt = BJJ.Point(Dx[j], Dy[j]);
            _requirePrimeSubgroupPoint(
                pt,
                "partial decrypt point not on BJJ curve",
                "partial decrypt point not in prime-order subgroup"
            );
            partials[authIndex].shares.push(pt);
        }
        partialCount++;

        emit PartialDecryptionSubmitted(authIndex);
    }

    function finalizeTally(
        uint256[] calldata authIndices,
        uint256[] calldata lagrangeCoeffs
    ) external onlyOwner onlyAfterVotingClosed {
        require(authIndices.length == lagrangeCoeffs.length, "length mismatch");
        require(authIndices.length >= threshold, "below threshold");

        for (uint256 ii = 0; ii < authIndices.length; ii++) {
            require(authIndices[ii] < numAuth, "authority index out of range");
            require(lagrangeCoeffs[ii] < BJJ.L, "lagrange coeff out of range");
            for (uint256 jj = 0; jj < ii; jj++) {
                require(authIndices[ii] != authIndices[jj], "duplicate authority index");
            }
        }

        delete messagePoints;
        for (uint256 j = 0; j < k; j++) {
            BJJ.Point memory combinedShare = BJJ.identity();

            for (uint256 ii = 0; ii < authIndices.length; ii++) {
                uint256 idx = authIndices[ii];
                require(partials[idx].submitted, "share not submitted");
                BJJ.Point memory term = BJJ.scalarMul(
                    partials[idx].shares[j],
                    lagrangeCoeffs[ii]
                );
                combinedShare = BJJ.add(combinedShare, term);
            }

            BJJ.Point memory messagePoint = BJJ.add(
                tally[j].C,
                BJJ.negate(combinedShare)
            );
            messagePoints.push(messagePoint);
        }

        finalized = true;
        emit TallyFinalized(block.timestamp);
    }

    function getCiphertext(uint256 j)
        external
        view
        returns (uint256 Rx, uint256 Ry, uint256 Cx, uint256 Cy)
    {
        require(j < k, "candidate index out of range");
        ElGamalCt storage ct = tally[j];
        return (ct.R.x, ct.R.y, ct.C.x, ct.C.y);
    }

    function getMessagePoint(uint256 j)
        external
        view
        returns (uint256 Mx, uint256 My)
    {
        require(finalized, "not finalized");
        require(j < k, "candidate index out of range");
        return (messagePoints[j].x, messagePoints[j].y);
    }

    function getAllMessagePoints()
        external
        view
        returns (uint256[] memory xs, uint256[] memory ys)
    {
        require(finalized, "not finalized");
        xs = new uint256[](k);
        ys = new uint256[](k);
        for (uint256 j = 0; j < k; j++) {
            xs[j] = messagePoints[j].x;
            ys[j] = messagePoints[j].y;
        }
    }

    function _currentPhase() private view returns (Phase) {
        if (finalized) {
            return Phase.TallyFinalized;
        }
        if (block.timestamp < votingStartsAt) {
            return Phase.Pending;
        }
        if (block.timestamp <= votingEndsAt) {
            return Phase.VotingOpen;
        }
        return Phase.VotingClosed;
    }
}

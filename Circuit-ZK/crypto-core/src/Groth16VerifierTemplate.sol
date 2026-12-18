// SPDX-License-Identifier: MIT 
pragma solidity ^0.8.20;

library Pairing {
    struct G1Point { uint256 X; uint256 Y; }
    struct G2Point { uint256[2] X; uint256[2] Y; }

    /// @dev Negate a G1 point (additive inverse).
    function negate(G1Point memory p) internal pure returns (G1Point memory) {
        if (p.X == 0 && p.Y == 0) return G1Point(0, 0);
        return G1Point(
            p.X,
            21888242871839275222246405745257275088696311157297823662689037894645226208583 - p.Y
        );
    }

    /// @dev Add two G1 points using BN254 precompile (0x06).
    function addition(G1Point memory p1, G1Point memory p2)
        internal view returns (G1Point memory r)
    {
        uint256[4] memory input = [p1.X, p1.Y, p2.X, p2.Y];
        bool success;
        assembly {
            success := staticcall(gas(), 6, input, 0x80, r, 0x40)
        }
        require(success, "pairing: add failed");
    }

    /// @dev Scalar-multiply a G1 point using BN254 precompile (0x07).
    function scalar_mul(G1Point memory p, uint256 s)
        internal view returns (G1Point memory r)
    {
        uint256[3] memory input = [p.X, p.Y, s];
        bool success;
        assembly {
            success := staticcall(gas(), 7, input, 0x60, r, 0x40)
        }
        require(success, "pairing: mul failed");
    }

    /// @dev Multi-pairing check using BN254 precompile (0x08). Returns true iff product = 1.
    function pairing(G1Point[] memory p1, G2Point[] memory p2)
        internal view returns (bool)
    {
        require(p1.length == p2.length, "pairing: length mismatch");
        uint256 elements = p1.length;
        uint256 inputSize = elements * 6;
        uint256[] memory input = new uint256[](inputSize);
        for (uint256 i = 0; i < elements; i++) {
            input[i*6+0] = p1[i].X;
            input[i*6+1] = p1[i].Y;
            input[i*6+2] = p2[i].X[0]; // x.c1 (imaginary)
            input[i*6+3] = p2[i].X[1]; // x.c0 (real)
            input[i*6+4] = p2[i].Y[0]; // y.c1
            input[i*6+5] = p2[i].Y[1]; // y.c0
        }
        uint256[1] memory out;
        bool success;
        assembly {
            success := staticcall(gas(), 8, add(input, 32), mul(inputSize, 32), out, 32)
        }
        require(success, "pairing: call failed");
        return out[0] != 0;
    }
}

/// @title Groth16Verifier
/// @notice BN254 Groth16 verifier with VK baked in at generation time.
///         Regenerate this file from Rust whenever circuit parameters change.
contract Groth16Verifier {
    using Pairing for *;

    struct VerifyingKey {
        Pairing.G1Point alpha;
        Pairing.G2Point beta;
        Pairing.G2Point gamma;
        Pairing.G2Point delta;
        Pairing.G1Point[] IC;
    }

    struct Proof {
        Pairing.G1Point A;
        Pairing.G2Point B;
        Pairing.G1Point C;
    }

    function verifyingKey() internal pure returns (VerifyingKey memory vk) {
        vk.alpha = Pairing.G1Point(__AX__, __AY__);
        vk.beta  = Pairing.G2Point([__BX1__,__BX0__], [__BY1__,__BY0__]);
        vk.gamma = Pairing.G2Point([__GX1__,__GX0__], [__GY1__,__GY0__]);
        vk.delta = Pairing.G2Point([__DX1__,__DX0__], [__DY1__,__DY0__]);
        vk.IC    = new Pairing.G1Point[](__IC_LEN__);
        __IC_POINTS__
    }

    /// @notice Returns expected public input count (5 + 4*K). Baked in at generation time.
    function nPub() external pure returns (uint256) { return __N_PUB__; }

    /// @notice Verify a Groth16 proof against embedded VK.
    /// @param input  Public inputs (length must be __N_PUB__).
    /// @param proof  The Groth16 proof (A in G1, B in G2, C in G1).
    /// @return True iff the proof is valid for the given inputs.
    function verify(uint256[] memory input, Proof memory proof)
        public view returns (bool)
    {
        require(input.length == __N_PUB__, "wrong input length");
        VerifyingKey memory vk = verifyingKey();

        // Compute vk_x = IC[0] + sum_i(input[i] * IC[i+1])
        Pairing.G1Point memory vk_x = vk.IC[0];
        for (uint256 i = 0; i < input.length; i++) {
            vk_x = Pairing.addition(vk_x, Pairing.scalar_mul(vk.IC[i+1], input[i]));
        }

        // Pairing check: e(-A,B) * e(alpha,beta) * e(vk_x,gamma) * e(C,delta) == 1
        Pairing.G1Point[] memory p1 = new Pairing.G1Point[](4);
        Pairing.G2Point[] memory p2 = new Pairing.G2Point[](4);
        p1[0] = Pairing.negate(proof.A); p2[0] = proof.B;
        p1[1] = vk.alpha;                p2[1] = vk.beta;
        p1[2] = vk_x;                    p2[2] = vk.gamma;
        p1[3] = proof.C;                 p2[3] = vk.delta;
        return Pairing.pairing(p1, p2);
    }
}

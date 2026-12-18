// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IGroth16Verifier {
    struct G1Point {
        uint256 X;
        uint256 Y;
    }

    struct G2Point {
        uint256[2] X;
        uint256[2] Y;
    }

    struct Proof {
        G1Point A;
        G2Point B;
        G1Point C;
    }

    function nPub() external view returns (uint256);

    function verify(
        uint256[] memory input,
        Proof memory proof
    ) external view returns (bool);
}

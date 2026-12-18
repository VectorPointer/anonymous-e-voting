// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

library BJJ {
    uint256 internal constant P =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 internal constant D =
        9706598848417545097372247223557719406784115219466060233080913168975159366771;
    // Prime-order subgroup / scalar-field order from `ark_ed_on_bn254::Fr`.
    uint256 internal constant L =
        2736030358979909402780800718157159386076813972158567259200215660948447373041;

    struct Point {
        uint256 x;
        uint256 y;
    }

    function identity() internal pure returns (Point memory) {
        return Point(0, 1);
    }

    function isIdentity(Point memory point) internal pure returns (bool) {
        return point.x == 0 && point.y == 1;
    }

    function negate(Point memory point) internal pure returns (Point memory) {
        if (isIdentity(point)) {
            return identity();
        }
        return Point(addmod(0, P - point.x, P), point.y);
    }

    function modInv(uint256 value) internal view returns (uint256) {
        return modExp(value, P - 2, P);
    }

    // Uses the EVM modexp precompile (0x05, EIP-198 / EIP-2565) instead of a
    // software loop. The software loop takes ~34 seconds of wall-clock time for
    // a 254-bit exponent, exceeding the QBFT consensus round timeout and making
    // any transaction that calls scalarMul unmineble.
    function modExp(
        uint256 base,
        uint256 exponent,
        uint256 modulus
    ) internal view returns (uint256 result) {
        assembly {
            let ptr := mload(0x40)
            mstore(ptr,        0x20) // base length
            mstore(add(ptr, 0x20), 0x20) // exponent length
            mstore(add(ptr, 0x40), 0x20) // modulus length
            mstore(add(ptr, 0x60), base)
            mstore(add(ptr, 0x80), exponent)
            mstore(add(ptr, 0xa0), modulus)
            if iszero(staticcall(gas(), 0x05, ptr, 0xc0, ptr, 0x20)) {
                revert(0, 0)
            }
            result := mload(ptr)
        }
    }

    function add(
        Point memory left,
        Point memory right
    ) internal view returns (Point memory) {
        if (isIdentity(left)) {
            return right;
        }
        if (isIdentity(right)) {
            return left;
        }

        uint256 x1x2 = mulmod(left.x, right.x, P);
        uint256 y1y2 = mulmod(left.y, right.y, P);
        uint256 dx1x2y1y2 = mulmod(mulmod(D, x1x2, P), y1y2, P);

        uint256 xNum = addmod(mulmod(left.x, right.y, P), mulmod(left.y, right.x, P), P);
        uint256 xDen = addmod(1, dx1x2y1y2, P);

        uint256 yNum = addmod(y1y2, P - x1x2, P);
        uint256 yDen = addmod(1, P - dx1x2y1y2, P);

        return Point(
            mulmod(xNum, modInv(xDen), P),
            mulmod(yNum, modInv(yDen), P)
        );
    }

    function scalarMul(
        Point memory point,
        uint256 scalar
    ) internal view returns (Point memory result) {
        result = identity();
        Point memory current = point;
        uint256 value = scalar;
        while (value > 0) {
            if ((value & 1) == 1) {
                result = add(result, current);
            }
            current = add(current, current);
            value >>= 1;
        }
    }

    function isOnCurve(Point memory point) internal pure returns (bool) {
        if (point.x >= P || point.y >= P) {
            return false;
        }
        uint256 x2 = mulmod(point.x, point.x, P);
        uint256 y2 = mulmod(point.y, point.y, P);
        uint256 lhs = addmod(x2, y2, P);
        uint256 rhs = addmod(1, mulmod(mulmod(D, x2, P), y2, P), P);
        return lhs == rhs;
    }

    function isInPrimeSubgroupAssumingOnCurve(
        Point memory point
    ) internal view returns (bool) {
        return isIdentity(scalarMul(point, L));
    }

    function isInPrimeSubgroup(
        Point memory point
    ) internal view returns (bool) {
        return
            isOnCurve(point) && isInPrimeSubgroupAssumingOnCurve(point);
    }
}

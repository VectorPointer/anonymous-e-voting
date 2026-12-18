// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./IGroth16Verifier.sol";

/// @title MockGroth16Verifier
/// @notice Configurable mock for unit testing VotingContract.
///         Always accepts OR always rejects proofs; never does real cryptography.
contract MockGroth16Verifier is IGroth16Verifier {
    address public owner;
    uint256 private immutable _nPub;
    bool private _shouldAccept;
    bool private _shouldRevert;

    modifier onlyOwner() {
        require(msg.sender == owner, "ONLY_OWNER");
        _;
    }

    constructor(uint256 nPub_, bool shouldAccept_) {
        require(nPub_ > 0, "EMPTY_NPUB");
        owner = msg.sender;
        _nPub = nPub_;
        _shouldAccept = shouldAccept_;
    }

    function setShouldAccept(bool val) external onlyOwner {
        _shouldAccept = val;
    }

    function setShouldRevert(bool val) external onlyOwner {
        _shouldRevert = val;
    }

    function nPub() external view override returns (uint256) {
        return _nPub;
    }

    function verify(uint256[] memory input, Proof memory)
        external
        view
        override
        returns (bool)
    {
        require(input.length == _nPub, "wrong input length");
        if (_shouldRevert) {
            revert("MOCK_GROTH16_REVERT");
        }
        return _shouldAccept;
    }
}

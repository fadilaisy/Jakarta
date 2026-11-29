// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

library Hashes {
    function pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }
}

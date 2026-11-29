// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Hashes} from "./Hashes.sol";

/// @dev Tiny in-test Merkle builder compatible with OZ MerkleProof (sorted-pair hashing).
library Merkle {
    function root(bytes32[] memory leaves) internal pure returns (bytes32) {
        bytes32[] memory layer = leaves;
        while (layer.length > 1) layer = _next(layer);
        return layer[0];
    }

    function proof(bytes32[] memory leaves, uint256 index) internal pure returns (bytes32[] memory out) {
        bytes32[] memory tmp = new bytes32[](32);
        uint256 n;
        bytes32[] memory layer = leaves;
        while (layer.length > 1) {
            uint256 sib = index ^ 1;
            if (sib < layer.length) tmp[n++] = layer[sib];
            layer = _next(layer);
            index /= 2;
        }
        out = new bytes32[](n);
        for (uint256 i; i < n; ++i) out[i] = tmp[i];
    }

    function _next(bytes32[] memory layer) private pure returns (bytes32[] memory nxt) {
        nxt = new bytes32[]((layer.length + 1) / 2);
        for (uint256 i; i < nxt.length; ++i) {
            uint256 l = 2 * i;
            nxt[i] = l + 1 < layer.length ? Hashes.pair(layer[l], layer[l + 1]) : layer[l];
        }
    }
}

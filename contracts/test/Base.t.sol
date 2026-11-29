// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AirdropVault} from "../src/AirdropVault.sol";
import {MockTUSD8} from "./utils/MockTUSD8.sol";
import {Merkle} from "./utils/Merkle.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

abstract contract Base is Test {
    AirdropVault vault;
    IERC20 token;

    address m0 = makeAddr("mayor0");
    address m1 = makeAddr("mayor1");
    address m2 = makeAddr("mayor2");
    address treasury = makeAddr("treasury");

    uint256 courierKey = 0xC0C0;
    address courier = vm.addr(0xC0C0);

    uint256[] userKeys;
    address[] users;
    uint256[] amounts;
    bytes32[] leaves;
    bytes32 root;
    uint256 total;

    uint256 constant AMT = 100_000; // 0.1 tUSD8 (6 decimals)

    function _setUsers(uint256 n) internal {
        delete userKeys;
        delete users;
        delete amounts;
        delete leaves;
        total = 0;
        for (uint256 i; i < n; ++i) {
            uint256 k = 0xA11CE + i;
            userKeys.push(k);
            users.push(vm.addr(k));
            amounts.push(AMT * (i + 1));
            total += AMT * (i + 1);
        }
        for (uint256 i; i < n; ++i) {
            leaves.push(vault.leaf(users[i], amounts[i]));
        }
        root = Merkle.root(leaves);
    }

    function _proof(uint256 i) internal view returns (bytes32[] memory) {
        return Merkle.proof(leaves, i);
    }

    function _deploy(IERC20 t) internal {
        token = t;
        vault = new AirdropVault(t, treasury, [m0, m1, m2]);
    }

    function _activate(uint64 deadline) internal {
        vm.prank(m0);
        uint256 id = vault.proposeRound(root, total, deadline);
        vm.prank(m1);
        vault.approve(id);
    }

    function _grantCourier(uint128 cap, uint128 perClaim, uint64 expiry) internal {
        vm.prank(m0);
        uint256 id = vault.proposeCourier(courier, cap, perClaim, expiry);
        vm.prank(m2);
        vault.approve(id);
    }

    function _signClaim(uint256 key, address account, uint256 amount, address relayer, uint256 dl)
        internal
        view
        returns (bytes memory)
    {
        bytes32 digest = vault.claimDigest(vault.currentRound(), account, amount, relayer, dl);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }
}

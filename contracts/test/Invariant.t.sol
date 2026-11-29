// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {AirdropVault} from "../src/AirdropVault.sol";
import {MockTUSD8} from "./utils/MockTUSD8.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Test} from "forge-std/Test.sol";

/// @dev Drives random claims, courier relays, revokes, pauses and time jumps.
contract Handler is Test {
    AirdropVault vault;
    Base base;
    address[] users;
    uint256[] keys;
    uint256[] amounts;
    bytes32[][] proofs;
    address courier;
    address[3] mayors;

    uint256 public paidOut;
    mapping(address => uint256) public received;

    constructor(
        AirdropVault v,
        address[] memory u,
        uint256[] memory k,
        uint256[] memory a,
        bytes32[][] memory p,
        address c,
        address[3] memory m
    ) {
        vault = v;
        users = u;
        keys = k;
        amounts = a;
        courier = c;
        mayors = m;
        for (uint256 i; i < p.length; ++i) proofs.push(p[i]);
    }

    function claim(uint256 i) external {
        i = bound(i, 0, users.length - 1);
        vm.prank(users[i]);
        try vault.claim(amounts[i], proofs[i]) {
            paidOut += amounts[i];
            received[users[i]] += amounts[i];
        } catch {}
    }

    function claimTwiceAttempt(uint256 i, uint256 bogus) external {
        i = bound(i, 0, users.length - 1);
        vm.prank(users[i]);
        try vault.claim(bogus, proofs[i]) {
            paidOut += bogus;
            received[users[i]] += bogus;
        } catch {}
    }

    function relay(uint256 i) external {
        i = bound(i, 0, users.length - 1);
        uint256 dl = block.timestamp + 1 hours;
        bytes32 digest = vault.claimDigest(vault.currentRound(), users[i], amounts[i], courier, dl);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[i], digest);
        vm.prank(courier);
        try vault.claimFor(users[i], amounts[i], proofs[i], dl, abi.encodePacked(r, s, v)) {
            paidOut += amounts[i];
            received[users[i]] += amounts[i];
        } catch {}
    }

    function revoke(uint256 m) external {
        vm.prank(mayors[bound(m, 0, 2)]);
        vault.revokeCourier(courier);
    }

    function pause(uint256 m) external {
        vm.prank(mayors[bound(m, 0, 2)]);
        vault.pause();
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 0, 2 days));
    }
}

contract AirdropVaultInvariantTest is Base {
    Handler handler;
    MockTUSD8 mock;
    uint256 funded;
    uint128 courierCap;

    function setUp() public {
        vm.warp(1_765_000_000);
        mock = new MockTUSD8();
        _deploy(IERC20(address(mock)));
        _setUsers(8);
        funded = total;
        mock.mint(address(vault), funded);
        uint64 deadline = uint64(block.timestamp + 7 days);
        _activate(deadline);
        courierCap = uint128(total / 2);
        _grantCourier(courierCap, uint128(AMT * 4), deadline);

        bytes32[][] memory proofs = new bytes32[][](users.length);
        for (uint256 i; i < users.length; ++i) proofs[i] = _proof(i);
        handler = new Handler(vault, users, userKeys, amounts, proofs, courier, [m0, m1, m2]);
        targetContract(address(handler));
    }

    /// Money is conserved: vault balance + everything paid out == funded.
    function invariant_conservation() public view {
        assertEq(token.balanceOf(address(vault)) + handler.paidOut(), funded);
    }

    /// The round never pays more than the Mayors approved.
    function invariant_roundTotalNeverExceeded() public view {
        (, uint128 t, uint128 claimed,) = vault.rounds(1);
        assertLe(claimed, t);
        assertEq(claimed, handler.paidOut());
    }

    /// Nobody gets more than their single allocation.
    function invariant_eachUserAtMostOnce() public view {
        for (uint256 i; i < users.length; ++i) {
            assertLe(handler.received(users[i]), amounts[i]);
        }
    }

    /// The Courier never relays past its cap.
    function invariant_courierWithinCap() public view {
        (, uint128 spent,,) = vault.couriers(courier);
        assertLe(spent, courierCap);
    }
}

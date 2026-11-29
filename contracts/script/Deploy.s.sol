// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {AirdropVault} from "../src/AirdropVault.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// Deploy to QDay Aevum testnet (chain 44005). Aevum wants legacy (type-0) txs:
///   forge script script/Deploy.s.sol --rpc-url $AEVUM_RPC_URL --broadcast --legacy \
///     --private-key $DEPLOYER_KEY
/// Env: MAYOR_0, MAYOR_1, MAYOR_2, TREASURY
contract Deploy is Script {
    address constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (AirdropVault vault) {
        require(block.chainid == 44005, "Aevum testnet only");
        address[3] memory mayors = [vm.envAddress("MAYOR_0"), vm.envAddress("MAYOR_1"), vm.envAddress("MAYOR_2")];
        address treasury = vm.envAddress("TREASURY");
        vm.startBroadcast();
        vault = new AirdropVault(IERC20(TUSD8), treasury, mayors);
        vm.stopBroadcast();
        console2.log("AirdropVault:", address(vault));
    }
}

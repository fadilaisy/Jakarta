import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export const vaultAbi = require("./abi/AirdropVault.json");

/** EIP-712 typed data a claimant signs so the Courier can relay their claim. */
export function claimTypedData({ chainId, vault, round, account, amount, courier, deadline }) {
  return {
    domain: { name: "DropCity AirdropVault", version: "1", chainId, verifyingContract: vault },
    types: {
      Claim: [
        { name: "round", type: "uint256" },
        { name: "account", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "courier", type: "address" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Claim",
    message: { round: BigInt(round), account, amount: BigInt(amount), courier, deadline: BigInt(deadline) },
  };
}

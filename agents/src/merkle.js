// Builds the claim list tree. Leaf = keccak(keccak(abi.encode(address, uint256))), same as AirdropVault.leaf().
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

export function buildTree(entries) {
  const values = entries.map((e) => [e.address, BigInt(e.amount).toString()]);
  return StandardMerkleTree.of(values, ["address", "uint256"]);
}

/** Flat JSON the Courier and UI can serve: { root, total, claims: { addr: { amount, proof } } } */
export function toClaimsFile(tree) {
  const claims = {};
  let total = 0n;
  for (const [i, [address, amount]] of tree.entries()) {
    claims[address.toLowerCase()] = { amount: String(amount), proof: tree.getProof(i) };
    total += BigInt(amount);
  }
  return { root: tree.root, total: total.toString(), claims };
}

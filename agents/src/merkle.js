// Builds the claim list tree. Leaf = keccak(keccak(abi.encode(address, uint256))), same as AirdropVault.leaf().
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

export function buildTree(entries) {
  const unique = new Set();
  for (const {address, amount} of entries) {
    const key = address.toLowerCase();
    if (unique.has(key)) throw new Error("Duplicate wallet");
    if (/^0x0{40}$/.test(key) || BigInt(amount) <= 0n) throw new Error("Invalid allocation");
    unique.add(key);
  }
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

// Independently reconstruct the entire distribution before proposing, approving or serving it.
export function auditList(file, expected = file) {
  const entries = Object.entries(file.claims).map(([address, { amount }]) => ({ address, amount }));
  const rebuilt = toClaimsFile(buildTree(entries));
  if (rebuilt.root !== file.root || rebuilt.total !== String(file.total) ||
      rebuilt.root !== expected.root || rebuilt.total !== String(expected.total)) {
    throw new Error("The allocation list does not match the root and total");
  }
  for (const {address} of entries) {
    if (address !== address.toLowerCase() ||
        JSON.stringify(file.claims[address].proof) !== JSON.stringify(rebuilt.claims[address].proof)) {
      throw new Error("Invalid allocation proof for " + address);
    }
  }
  return { wallets: entries.length, total: rebuilt.total, root: rebuilt.root };
}

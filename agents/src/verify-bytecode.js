#!/usr/bin/env node
// Explorer verification on Aevum is broken, so prove the deployed code is this repo's code.
// Compares on-chain runtime bytecode with the Foundry artifact, masking immutables and metadata.
// Usage: VAULT=0x.. node src/verify-bytecode.js [../contracts/out/AirdropVault.sol/AirdropVault.json]
import fs from "node:fs";
import { publicClient, requireChain } from "./config.js";

export function normalise(hex, immutableRefs) {
  const b = Buffer.from(hex.replace(/^0x/, ""), "hex");
  for (const refs of Object.values(immutableRefs ?? {})) for (const { start, length } of refs) b.fill(0, start, start + length);
  const metaLen = b.readUInt16BE(b.length - 2) + 2; // CBOR metadata (compiler hash) at the end
  return b.subarray(0, b.length - metaLen).toString("hex");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const art = JSON.parse(fs.readFileSync(process.argv[2] ?? "../contracts/out/AirdropVault.sol/AirdropVault.json", "utf8"));
  const pc = publicClient();
  requireChain(await pc.getChainId());
  const onchain = await pc.getCode({ address: process.env.VAULT });
  const refs = art.deployedBytecode.immutableReferences;
  const ok = normalise(onchain, refs) === normalise(art.deployedBytecode.object, refs);
  console.log(ok ? `MATCH: ${process.env.VAULT} runs this repo's AirdropVault` : "MISMATCH");
  process.exit(ok ? 0 : 1);
}

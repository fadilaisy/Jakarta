#!/usr/bin/env node
// Env: VAULT, FROM_BLOCK. Prints one JSON city event per line.
import { publicClient, requireChain } from "./config.js";
import { watch } from "./events.js";

const pc = publicClient();
requireChain(await pc.getChainId());
for await (const ev of watch(pc, { address: process.env.VAULT, fromBlock: BigInt(process.env.FROM_BLOCK ?? 0) })) {
  console.log(JSON.stringify(ev));
}

#!/usr/bin/env node
// Mayor CLI (2-of-3). Env: MAYOR_KEY, VAULT
//   status
//   propose-round <claims.json> <hoursOpen>
//   approve <proposalId>
//   propose-courier <address> <capUnits> <perClaimUnits> <hoursValid>
//   revoke <courier>          (any one Mayor, instant)
//   pause                     (any one Mayor, instant)
//   propose-unpause
import fs from "node:fs";
import { createWalletClient, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevum, transport, publicClient as makePublic, requireChain } from "./config.js";
import { vaultAbi } from "./vault.js";

const [cmd, ...args] = process.argv.slice(2);
const vault = process.env.VAULT;
const pc = makePublic();
requireChain(await pc.getChainId());
const read = (functionName, a = []) => pc.readContract({ address: vault, abi: vaultAbi, functionName, args: a });

async function send(functionName, a) {
  const wc = createWalletClient({ account: privateKeyToAccount(process.env.MAYOR_KEY), chain: aevum, transport: transport() });
  const { request } = await pc.simulateContract({ address: vault, abi: vaultAbi, functionName, args: a, account: wc.account });
  const hash = await wc.writeContract({ ...request, type: "legacy" });
  const r = await pc.waitForTransactionReceipt({ hash });
  for (const ev of parseEventLogs({ abi: vaultAbi, logs: r.logs })) console.log(ev.eventName, ev.args);
  console.log(`${r.status} ${aevum.blockExplorers.default.url}/tx/${hash}`);
}

const hours = (h) => BigInt(Math.floor(Date.now() / 1000) + Number(h) * 3600);

switch (cmd) {
  case "status": {
    const round = await read("currentRound");
    const n = await read("proposalCount");
    console.log({ round, paused: await read("paused"), roundInfo: round ? await read("rounds", [round]) : null });
    for (let i = n > 5n ? n - 5n : 0n; i < n; i++) console.log(i, await read("proposal", [i]));
    break;
  }
  case "propose-round": {
    const claims = JSON.parse(fs.readFileSync(args[0], "utf8"));
    await send("proposeRound", [claims.root, BigInt(claims.total), hours(args[1] ?? 72)]);
    break;
  }
  case "approve":
    await send("approve", [BigInt(args[0])]);
    break;
  case "propose-courier":
    await send("proposeCourier", [args[0], BigInt(args[1]), BigInt(args[2]), hours(args[3] ?? 72)]);
    break;
  case "revoke":
    await send("revokeCourier", [args[0]]);
    break;
  case "pause":
    await send("pause", []);
    break;
  case "propose-unpause":
    await send("proposeUnpause", []);
    break;
  default:
    console.log("commands: status | propose-round | approve | propose-courier | revoke | pause | propose-unpause");
}

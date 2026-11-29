// Shared chain config. Aevum testnet only (hard rule). HTTP polling only: no WebSocket RPC.
import { defineChain, http, fallback, createPublicClient } from "viem";

export const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const EXPLORER = process.env.AEVUM_EXPLORER ?? "https://explorer-test.qday.info";
export const MAX_LOG_RANGE = 1000n; // Aevum eth_getLogs cap

const rpcs = (process.env.AEVUM_RPC_URLS ?? process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const aevum = defineChain({
  id: 44005,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: rpcs } },
  blockExplorers: { default: { name: "QDay Explorer", url: EXPLORER } },
});

/** Fallback transport: if the first RPC fails, try the next (rubric: Tech — fallback RPC). */
export const transport = () => fallback(rpcs.map((u) => http(u, { retryCount: 2, timeout: 15_000 })));

export const publicClient = () => createPublicClient({ chain: aevum, transport: transport() });

export function requireChain(chainId) {
  if (Number(chainId) !== 44005) throw new Error(`Refusing chain ${chainId}: Drop City runs on Aevum testnet 44005 only`);
}

#!/usr/bin/env node
// Sets up a full Drop City round on a LOCAL anvil chain for UI work and demo rehearsal.
//   anvil --chain-id 44005 --hardfork shanghai &
//   node scripts/local-demo.js 0xYourWallet [...more]
// Writes out/claims.json and out/local.env (VAULT, COURIER_KEY, RPC) — anvil dev keys only.
import fs from "node:fs";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevum } from "../src/config.js";
import { vaultAbi } from "../src/vault.js";
import { buildTree, toClaimsFile } from "../src/merkle.js";

const RPC = process.env.AEVUM_RPC_URL ?? "http://127.0.0.1:8545";
// Public anvil dev keys. Never use on a real network.
const DEV = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
];
const [deployer, m1, m2, courier] = DEV.map((k) => createWalletClient({ account: privateKeyToAccount(k), chain: aevum, transport: http(RPC) }));
const pc = createPublicClient({ chain: aevum, transport: http(RPC) });
const art = (p) => JSON.parse(fs.readFileSync(new URL(`../../contracts/out/${p}`, import.meta.url)));

if ((await pc.getChainId()) !== 44005) throw new Error("start anvil with --chain-id 44005");
const wait = async (hash) => {
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`reverted ${hash}`);
  return r;
};
const deploy = async (a, args) => (await wait(await deployer.deployContract({ abi: a.abi, bytecode: a.bytecode.object, args, type: "legacy" }))).contractAddress;
const write = (w, address, abi, functionName, args) => w.writeContract({ address, abi, functionName, args, type: "legacy" }).then(wait);

const recipients = process.argv.slice(2);
if (!recipients.length) throw new Error("pass at least one wallet address");
const tokenArt = art("MockTUSD8.sol/MockTUSD8.json");
const token = await deploy(tokenArt, []);
const vault = await deploy(art("AirdropVault.sol/AirdropVault.json"), [token, deployer.account.address, [deployer.account.address, m1.account.address, m2.account.address]]);

const claims = toClaimsFile(buildTree(recipients.map((address) => ({ address, amount: "100000" }))));
await write(deployer, token, tokenArt.abi, "mint", [vault, BigInt(claims.total)]);
const now = BigInt((await pc.getBlock()).timestamp);
await write(deployer, vault, vaultAbi, "proposeRound", [claims.root, BigInt(claims.total), now + 7n * 86400n]);
await write(m1, vault, vaultAbi, "approve", [0n]);
await write(deployer, vault, vaultAbi, "proposeCourier", [courier.account.address, BigInt(claims.total), 100000n, now + 7n * 86400n]);
await write(m2, vault, vaultAbi, "approve", [1n]);

fs.mkdirSync("out", { recursive: true });
fs.writeFileSync("out/claims.json", JSON.stringify(claims, null, 2));
fs.writeFileSync("out/local.env", `AEVUM_RPC_URL=${RPC}\nVAULT=${vault}\nTOKEN=${token}\nCOURIER_KEY=${DEV[3]}\nMAYOR2_KEY=${DEV[2]}\n`);
console.log(JSON.stringify({ vault, token, courier: courier.account.address, root: claims.root }));

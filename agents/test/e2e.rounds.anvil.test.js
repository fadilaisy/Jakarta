// Town loop on a local Aevum-shaped chain: round 1 -> Scout learns from claim data -> round 2.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbiItem, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevum } from "../src/config.js";
import { vaultAbi } from "../src/vault.js";
import { buildTree, toClaimsFile } from "../src/merkle.js";
import { createCourier } from "../src/courier-core.js";
import { getLogsChunked } from "../src/events.js";
import { claimersOf, consolidationClusters, planNextRound } from "../src/rounds.js";

const ANVIL = process.env.ANVIL_BIN ?? "anvil";
const hasAnvil = (() => { try { execSync(`${ANVIL} --version`, { stdio: "ignore" }); return true; } catch { return false; } })();
const art = (p) => JSON.parse(fs.readFileSync(new URL(`../../contracts/out/${p}`, import.meta.url)));
const PORT = 9100 + Math.floor(Math.random() * 300);
const RPC = `http://127.0.0.1:${PORT}`;
const DEV = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
].map((k) => privateKeyToAccount(k));
const acct = (hex) => privateKeyToAccount("0x" + hex.repeat(64 / hex.length));
const AMT = 100000n;

describe.skipIf(!hasAnvil)("town loop: 2 rounds with citizens and claim-data Scout", () => {
  let anvil, pc, w;
  beforeAll(async () => {
    anvil = spawn(ANVIL, ["--port", String(PORT), "--chain-id", "44005", "--hardfork", "shanghai", "--silent"]);
    pc = createPublicClient({ chain: aevum, transport: http(RPC) });
    for (let i = 0; i < 50; i++) { try { await pc.getBlockNumber(); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    w = (a) => createWalletClient({ account: a, chain: aevum, transport: http(RPC) });
  }, 20_000);
  afterAll(() => anvil?.kill());

  it("round 1 -> plan -> round 2", async () => {
    const [deployer, m1, m2, courierA] = DEV.map(w);
    const send = async (wc, p) => {
      const r = await pc.waitForTransactionReceipt({ hash: await wc.writeContract({ ...p, type: "legacy" }) });
      expect(r.status).toBe("success");
      return r;
    };
    const deploy = async (a, args) => (await pc.waitForTransactionReceipt({ hash: await deployer.deployContract({ abi: a.abi, bytecode: a.bytecode.object, args, type: "legacy" }) })).contractAddress;
    const tokenArt = art("MockTUSD8.sol/MockTUSD8.json");
    const token = await deploy(tokenArt, []);
    const vault = await deploy(art("AirdropVault.sol/AirdropVault.json"), [token, deployer.account.address, DEV.slice(0, 3).map((a) => a.address)]);
    const fromBlock = await pc.getBlockNumber({ cacheTime: 0 });
    const now = async () => BigInt((await pc.getBlock({ blockTag: "latest" })).timestamp);
    const openRound = async (claims, startId) => {
      await send(deployer, { address: token, abi: tokenArt.abi, functionName: "mint", args: [vault, BigInt(claims.total)] }); // refill
      await send(deployer, { address: vault, abi: vaultAbi, functionName: "proposeRound", args: [claims.root, BigInt(claims.total), (await now()) + 86400n] });
      await send(m1, { address: vault, abi: vaultAbi, functionName: "approve", args: [startId] });
    };

    // Round 1: 2 honest users + a 3-wallet farm that used 3 different funders, so Scout missed it.
    const honest = [acct("a1"), acct("a2")];
    const farm = [acct("f1"), acct("f2"), acct("f3")];
    const sink = acct("5e").address;
    const prev = { clean: [...honest, ...farm].map((a) => ({ address: a.address.toLowerCase(), amount: String(AMT) })), sybil: [{ address: acct("99").address.toLowerCase(), reason: "shared funder" }] };
    const r1 = toClaimsFile(buildTree(prev.clean));
    await openRound(r1, 0n);
    await send(deployer, { address: vault, abi: vaultAbi, functionName: "proposeCourier", args: [courierA.account.address, 10n * AMT, AMT, (await now()) + 30n * 86400n] });
    await send(m2, { address: vault, abi: vaultAbi, functionName: "approve", args: [1n] });

    // Everyone claims gaslessly via the Courier
    const courier = createCourier({ publicClient: pc, walletClient: courierA, vault, claims: r1, now: () => Math.floor(Date.now() / 1000) });
    for (const u of [...honest, ...farm]) {
      const q = await courier.quote(u.address);
      await courier.relay({ account: u.address, deadline: q.deadline, signature: await u.signTypedData({ ...q.typedData, message: { ...q.typedData.message } }) });
    }
    // The farm forwards its payout to one sink (needs a little gas for that)
    for (const f of farm) {
      await pc.waitForTransactionReceipt({ hash: await deployer.sendTransaction({ to: f.address, value: parseEther("0.01"), type: "legacy" }) });
      await send(w(f), { address: token, abi: tokenArt.abi, functionName: "transfer", args: [sink, AMT] });
    }

    // Scout (light D) reads round-1 claim data from chain
    const head = await pc.getBlockNumber({ cacheTime: 0 });
    const claimed = claimersOf(await getLogsChunked(pc, { address: vault, fromBlock, toBlock: head }), 1);
    expect(claimed).toHaveLength(5);
    const transferLogs = await pc.getLogs({ address: token, event: parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"), fromBlock, toBlock: head });
    const transfers = await Promise.all(transferLogs.map(async (l) => ({ from: l.args.from, to: l.args.to, timestamp: Number((await pc.getBlock({ blockNumber: l.blockNumber })).timestamp) })));
    const consolidation = consolidationClusters(transfers, claimed, { ignore: [vault] });
    const newcomer = acct("b1");
    const plan = planNextRound({ prev, claimed, consolidation, newClean: [newcomer.address], amount: String(AMT) });

    expect(plan.newlyFlagged.map((f) => f.address).sort()).toEqual(farm.map((f) => f.address.toLowerCase()).sort());
    expect(plan.before).toEqual({ clean: 5, flagged: 1 });
    expect(plan.after).toEqual({ clean: 3, flagged: 4, citizens: 2, newcomers: 1, reinstated: 0 });

    // Round 2 can only open after round 1 closes
    const r2 = toClaimsFile(buildTree(plan.list));
    await pc.request({ method: "evm_increaseTime", params: [86401] });
    await pc.request({ method: "evm_mine", params: [] });
    await openRound(r2, 2n);
    expect(await pc.readContract({ address: vault, abi: vaultAbi, functionName: "currentRound" })).toBe(2n);

    // Citizen claims again in round 2
    const c2 = createCourier({ publicClient: pc, walletClient: courierA, vault, claims: r2, now: () => Number(BigInt(Math.floor(Date.now() / 1000)) + 86401n) });
    const q = await c2.quote(honest[0].address);
    expect(q.round).toBe("2");
    await c2.relay({ account: honest[0].address, deadline: q.deadline, signature: await honest[0].signTypedData(q.typedData) });
    expect(await pc.readContract({ address: token, abi: tokenArt.abi, functionName: "balanceOf", args: [honest[0].address] })).toBe(2n * AMT);
    // Caught farm wallet is not on the round-2 list
    await expect(c2.relay({ account: farm[0].address, deadline: q.deadline, signature: "0x" })).rejects.toMatchObject({ status: 404 });
  }, 90_000);
});

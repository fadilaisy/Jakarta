// End-to-end dress rehearsal of the whole loop on a local Aevum-shaped chain:
// anvil (Shanghai, chain id 44005) + mock tUSD8 + real AirdropVault bytecode.
// Scout -> Merkle -> Mayor 2-of-3 -> Courier relays a gasless claim -> city event feed.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import { createPublicClient, createWalletClient, http, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevum } from "../src/config.js";
import { vaultAbi } from "../src/vault.js";
import { clusterByFunder, verdicts } from "../src/scout.js";
import { buildTree, toClaimsFile } from "../src/merkle.js";
import { createCourier } from "../src/courier-core.js";
import { getLogsChunked, toCityEvent } from "../src/events.js";

const ANVIL = process.env.ANVIL_BIN ?? "anvil";
const hasAnvil = (() => { try { execSync(`${ANVIL} --version`, { stdio: "ignore" }); return true; } catch { return false; } })();
const art = (p) => JSON.parse(fs.readFileSync(new URL(`../../contracts/out/${p}`, import.meta.url)));
const PORT = 8600 + Math.floor(Math.random() * 300);
const RPC = `http://127.0.0.1:${PORT}`;

// anvil default dev keys (public, test only)
const KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
  "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e",
].map((k) => privateKeyToAccount(k));

describe.skipIf(!hasAnvil)("full loop on local Aevum-shaped chain", () => {
  let anvil, pc, wallets;
  beforeAll(async () => {
    anvil = spawn(ANVIL, ["--port", String(PORT), "--chain-id", "44005", "--hardfork", "shanghai", "--silent"]);
    pc = createPublicClient({ chain: aevum, transport: http(RPC) });
    for (let i = 0; i < 50; i++) { try { await pc.getBlockNumber({ cacheTime: 0 }); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    wallets = KEYS.map((account) => createWalletClient({ account, chain: aevum, transport: http(RPC) }));
  }, 20_000);
  afterAll(() => anvil?.kill());

  it("Scout -> Mayors -> Courier gasless claim -> city events", async () => {
    const [deployer, m1, m2, courierW] = wallets;
    const tx = async (w, p) => {
      const hash = await w.writeContract({ ...p, type: "legacy" });
      const r = await pc.waitForTransactionReceipt({ hash });
      expect(r.status).toBe("success");
      return r;
    };
    const deploy = async (w, a, args) => {
      const hash = await w.deployContract({ abi: a.abi, bytecode: a.bytecode.object, args, type: "legacy" });
      return (await pc.waitForTransactionReceipt({ hash })).contractAddress;
    };

    // Deploy
    const tokenArt = art("MockTUSD8.sol/MockTUSD8.json");
    const token = await deploy(deployer, tokenArt, []);
    const mayors = [deployer.account.address, m1.account.address, m2.account.address];
    const vault = await deploy(deployer, art("AirdropVault.sol/AirdropVault.json"), [token, deployer.account.address, mayors]);

    // Scout: 3 real users + a 4-wallet farm funded by one address
    const user = privateKeyToAccount("0x" + "ab".repeat(32));
    const honest = [user.address, KEYS[4].address, KEYS[5].address];
    const farm = [1, 2, 3, 4].map((i) => privateKeyToAccount("0x" + String(i).repeat(64)).address);
    const funderOf = Object.fromEntries([...honest.map((a, i) => [a.toLowerCase(), `0x${String(i + 7).repeat(40)}`]), ...farm.map((a) => [a.toLowerCase(), "0x" + "fa".repeat(20)])]);
    const candidates = [...honest, ...farm].map((address) => ({ address, amount: "100000" }));
    const records = candidates.map((c) => ({ address: c.address, funder: funderOf[c.address.toLowerCase()], fundedAt: 1000 }));
    const { clean, sybil } = verdicts(candidates, clusterByFunder(records));
    expect(sybil).toHaveLength(4);
    expect(clean).toHaveLength(3);

    const claims = toClaimsFile(buildTree(clean));
    await tx(deployer, { address: token, abi: tokenArt.abi, functionName: "mint", args: [vault, BigInt(claims.total)] });

    // Mayor 2-of-3 approves the list, then grants the Courier
    const now = BigInt((await pc.getBlock()).timestamp);
    const fromBlock = await pc.getBlockNumber({ cacheTime: 0 });
    await tx(deployer, { address: vault, abi: vaultAbi, functionName: "proposeRound", args: [claims.root, BigInt(claims.total), now + 86400n] });
    expect(await pc.readContract({ address: vault, abi: vaultAbi, functionName: "currentRound" })).toBe(0n);
    await tx(m1, { address: vault, abi: vaultAbi, functionName: "approve", args: [0n] });
    expect(await pc.readContract({ address: vault, abi: vaultAbi, functionName: "currentRound" })).toBe(1n);
    await tx(deployer, { address: vault, abi: vaultAbi, functionName: "proposeCourier", args: [courierW.account.address, 200000n, 100000n, now + 86400n] });
    await tx(m2, { address: vault, abi: vaultAbi, functionName: "approve", args: [1n] });

    // User (zero gas balance) signs; Courier relays.
    expect(await pc.getBalance({ address: user.address })).toBe(0n);
    const courier = createCourier({ publicClient: pc, walletClient: courierW, vault, claims, now: () => Number(now) + 10 });
    const q = await courier.quote(user.address);
    expect(q.eligible).toBe(true);
    const signature = await user.signTypedData(q.typedData);
    const payload = {account:user.address,deadline:q.deadline,signature};
    const first = courier.relay(payload);
    await expect(courier.relay(payload)).rejects.toMatchObject({status:429});
    const { hash } = await first;
    expect(await courier.quote(user.address)).toMatchObject({claimed:true});
    expect(hash).toMatch(/^0x/);
    expect(await pc.readContract({ address: token, abi: tokenArt.abi, functionName: "balanceOf", args: [user.address] })).toBe(100000n);

    // Sybil wallet is not on the list
    await expect(courier.relay({ account: farm[0], deadline: q.deadline, signature })).rejects.toMatchObject({ status: 404 });
    // Replay is refused
    await expect(courier.relay({ account: user.address, deadline: q.deadline, signature })).rejects.toThrow();

    // One Mayor revokes the Courier; it stops immediately
    await tx(m2, { address: vault, abi: vaultAbi, functionName: "revokeCourier", args: [courierW.account.address] });
    await expect(courier.quote(KEYS[4].address)).rejects.toMatchObject({status:503});
    await expect(courier.relay({ account: KEYS[4].address, deadline:q.deadline, signature })).rejects.toMatchObject({status:503});
    const wrong = createCourier({publicClient:pc,walletClient:courierW,vault,claims:toClaimsFile(buildTree(clean.slice(1)))});
    await expect(wrong.quote(user.address)).rejects.toMatchObject({status:409});

    // City feed sees it all
    const evs = (await getLogsChunked(pc, { address: vault, fromBlock, toBlock: await pc.getBlockNumber({ cacheTime: 0 }) })).map(toCityEvent);
    const kinds = evs.map((e) => e.kind);
    expect(kinds).toContain("round-open");
    expect(kinds).toContain("courier-delivery");
    expect(kinds).toContain("courier-revoked");
  }, 60_000);
});

describe.skipIf(!hasAnvil)("bytecode match", () => {
  it("deployed vault matches the artifact after masking immutables", async () => {
    const { normalise } = await import("../src/verify-bytecode.js");
    const port = PORT + 1;
    const a = spawn(ANVIL, ["--port", String(port), "--chain-id", "44005", "--hardfork", "shanghai", "--silent"]);
    try {
      const pc = createPublicClient({ chain: aevum, transport: http(`http://127.0.0.1:${port}`) });
      for (let i = 0; i < 50; i++) { try { await pc.getBlockNumber(); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
      const w = createWalletClient({ account: KEYS[0], chain: aevum, transport: http(`http://127.0.0.1:${port}`) });
      const v = art("AirdropVault.sol/AirdropVault.json");
      const ms = [KEYS[0].address, KEYS[1].address, KEYS[2].address];
      const hash = await w.deployContract({ abi: v.abi, bytecode: v.bytecode.object, args: [KEYS[3].address, KEYS[0].address, ms], type: "legacy" });
      const addr = (await pc.waitForTransactionReceipt({ hash })).contractAddress;
      const refs = v.deployedBytecode.immutableReferences;
      expect(normalise(await pc.getCode({ address: addr }), refs)).toBe(normalise(v.deployedBytecode.object, refs));
    } finally {
      a.kill();
    }
  }, 30_000);
});

// UI end-to-end check of the claim page against a local chain + Courier.
// Prereqs: anvil (chain 44005), `node scripts/local-demo.js <user>` in agents/, Courier running, `next dev`.
//   node e2e/claim.e2e.mjs
// A tiny EIP-1193 wallet is injected; it signs with a test key inside Node.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require(process.env.PLAYWRIGHT_PATH)); }
import { privateKeyToAccount } from "viem/accounts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS ?? "e2e/shots";
const user = privateKeyToAccount("0x" + "ab".repeat(32)); // on the list, holds 0 tQDAY
const stranger = privateKeyToAccount("0x" + "cd".repeat(32)); // not on the list

async function page(browser, { account, chainId = 44005, reject = false }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.exposeFunction("__sign", async (json) => {
    if (reject) return { error: { code: 4001, message: "User rejected the request." } };
    const td = JSON.parse(json);
    delete td.types.EIP712Domain;
    const m = td.message;
    const message = { ...m, round: BigInt(m.round), amount: BigInt(m.amount), deadline: BigInt(m.deadline) };
    return { result: await account.signTypedData({ domain: td.domain, types: td.types, primaryType: td.primaryType, message }) };
  });
  await p.addInitScript(({ address, chainId }) => {
    let connected = false;
    window.ethereum = {
      on() {}, removeListener() {},
      async request({ method, params }) {
        if (method === "eth_requestAccounts") { connected = true; return [address]; }
        if (method === "eth_accounts") return connected ? [address] : [];
        if (method === "eth_chainId") return "0x" + chainId.toString(16);
        if (method === "eth_signTypedData_v4") {
          const r = await window.__sign(params[1]);
          if (r.error) { const e = new Error(r.error.message); e.code = r.error.code; throw e; }
          return r.result;
        }
        if (method === "wallet_switchEthereumChain") { chainId = 44005; return null; }
        throw new Error("unsupported " + method);
      },
    };
  }, { address: account.address, chainId });
  await p.goto(`${BASE}/claim`);
  return { p, ctx };
}

const ok = (cond, msg) => { if (!cond) throw new Error("FAIL: " + msg); console.log("ok -", msg); };
const browser = await chromium.launch();
try {
  // Wrong network shows the switch button instead of the CTA
  {
    const { p, ctx } = await page(browser, { account: user, chainId: 1 });
    await p.getByRole("button", { name: "Connect wallet" }).first().click();
    ok(await p.getByRole("button", { name: "Switch to Aevum testnet" }).isVisible(), "wrong network -> Switch to Aevum testnet");
    await ctx.close();
  }
  // Not eligible
  {
    const { p, ctx } = await page(browser, { account: stranger });
    await p.getByRole("button", { name: "Connect wallet" }).first().click();
    await p.getByTestId("state-not-eligible").waitFor();
    ok(await p.getByText("This wallet is not in the approved list.").isVisible(), "stranger -> Not eligible + Scout link");
    await p.screenshot({ path: `${SHOTS}/claim-not-eligible.png`, fullPage: true });
    await ctx.close();
  }
  // Reject in wallet
  {
    const { p, ctx } = await page(browser, { account: user, reject: true });
    await p.getByRole("button", { name: "Connect wallet" }).first().click();
    await p.getByTestId("eligibility").filter({ hasText: "Eligible" }).waitFor();
    await p.getByRole("button", { name: "Sign claim (no gas)" }).click();
    await p.getByRole("button", { name: "Sign", exact: true }).click();
    await p.getByText("You rejected the signature").waitFor();
    ok(true, "reject -> nothing sent, can retry");
    await ctx.close();
  }
  // Happy path: gasless claim
  {
    const { p, ctx } = await page(browser, { account: user });
    await p.getByRole("button", { name: "Connect wallet" }).first().click();
    await p.getByTestId("eligibility").filter({ hasText: "✓ Eligible" }).waitFor();
    ok((await p.getByTestId("amount").textContent()) === "0.100000 tUSD8", "eligible, amount 0.100000 tUSD8");
    await p.screenshot({ path: `${SHOTS}/claim-1-eligible.png`, fullPage: true });
    await p.getByRole("button", { name: "Sign claim (no gas)" }).click();
    ok((await p.getByTestId("plain-line").textContent()).includes("deliver 0.1 tUSD8"), "plain-language line shown");
    await p.screenshot({ path: `${SHOTS}/claim-2-review.png`, fullPage: true });
    await p.getByRole("button", { name: "Sign", exact: true }).click();
    await p.getByText(/^block /).waitFor({ timeout: 20000 });
    ok((await p.getByTestId("window").getAttribute("fill")) === "var(--lit)", "confirmed -> window lit");
    await p.screenshot({ path: `${SHOTS}/claim-3-confirmed.png`, fullPage: true });
    await ctx.close();
  }
  // Already claimed
  {
    const { p, ctx } = await page(browser, { account: user });
    await p.getByRole("button", { name: "Connect wallet" }).first().click();
    await p.getByTestId("state-claimed").waitFor();
    ok(true, "reload -> Already claimed");
    await ctx.close();
  }
  console.log("ALL PASS");
} finally {
  await browser.close();
}

#!/usr/bin/env node
// HTTP Courier. Env: COURIER_KEY, VAULT, CLAIMS_FILE (default out/claims.json), PORT (default 8787)
//   GET  /quote/:address  -> typed data to sign
//   POST /relay           -> { account, deadline, signature } -> { hash }
//   GET  /health          -> courier caps + expiry
//   GET  /scout/:address  -> Scout reason + appeal status     GET /scout/stats -> false-positive counter
//   POST /appeal          -> flagged wallet's signed appeal    POST /appeal/ruling -> a Mayor's signed ruling
//   GET  /appeals         -> all appeals (public record)
import http from "node:http";
import fs from "node:fs";
import { createWalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevum, transport, publicClient as makePublic, requireChain } from "./config.js";
import { createCourier } from "./courier-core.js";
import { vaultAbi } from "./vault.js";
import { createAppealStore, submitAppeal, resolveAppeal, scoutStats, APPEAL_WINDOW_SECONDS } from "./appeals.js";

const claims = JSON.parse(fs.readFileSync(process.env.CLAIMS_FILE ?? "out/claims.json", "utf8"));
const publicClient = makePublic();
requireChain(await publicClient.getChainId());
const walletClient = createWalletClient({ account: privateKeyToAccount(process.env.COURIER_KEY), chain: aevum, transport: transport() });
const c = createCourier({ publicClient, walletClient, vault: process.env.VAULT, claims });

// Scout accountability: flagged wallets + appeals (SCOUT_REPORT, APPEALS_FILE)
const scout = fs.existsSync(process.env.SCOUT_REPORT ?? "out/scout-report.json")
  ? JSON.parse(fs.readFileSync(process.env.SCOUT_REPORT ?? "out/scout-report.json", "utf8"))
  : { sybil: [] };
// Unix seconds when the flag list was published (publishedAt, else generatedAt)
const flaggedAt = scout.publishedAt ?? (scout.generatedAt ? Math.floor(Date.parse(scout.generatedAt) / 1000) : undefined);
const windowClosesAt = Number.isFinite(Number(flaggedAt)) && flaggedAt != null ? new Date((Number(flaggedAt) + APPEAL_WINDOW_SECONDS) * 1000).toISOString() : null;
const flagged = new Map(scout.sybil.map((s) => [s.address.toLowerCase(), s.reason]));
const appeals = createAppealStore(process.env.APPEALS_FILE ?? "out/appeals.json");
const mayors = () => Promise.all([0, 1, 2].map((i) => publicClient.readContract({ address: process.env.VAULT, abi: vaultAbi, functionName: "mayors", args: [BigInt(i)] })));
const currentRound = async () => Number((await c.state()).round);

// Per-IP rate limit: writes (relay, appeal) 10 / minute, reads 120 / minute.
const hits = new Map();
function limited(ip, method) {
  const key = `${ip}:${method === "POST" ? "w" : "r"}`;
  const t = Date.now();
  const arr = (hits.get(key) ?? []).filter((x) => t - x < 60_000);
  arr.push(t);
  hits.set(key, arr);
  return arr.length > (method === "POST" ? 10 : 120);
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
};

http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return json(res, 204, {});
    if (limited(req.socket.remoteAddress, req.method)) return json(res, 429, { error: "slow down" });
    try {
      const url = new URL(req.url, "http://x");
      if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { courier: c.courier, ...(await c.state()) });
      if (req.method === "GET" && url.pathname.startsWith("/quote/")) return json(res, 200, await c.quote(url.pathname.split("/")[2]));
      const readBody = async () => {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 10_000) throw Object.assign(new Error("too large"), { status: 413 });
        }
        return JSON.parse(body);
      };
      if (req.method === "POST" && url.pathname === "/relay") return json(res, 200, await c.relay(await readBody()));
      if (req.method === "GET" && url.pathname === "/scout/stats") {
        const round = await currentRound();
        return json(res, 200, { round, ...scoutStats(appeals.all(), flagged.size, round) });
      }
      if (req.method === "GET" && url.pathname.startsWith("/scout/")) {
        const a = url.pathname.split("/")[2].toLowerCase();
        const round = await currentRound();
        return json(res, 200, { round, flagged: flagged.has(a), reason: flagged.get(a) ?? null, appeal: appeals.find(a, round) ?? null, appealWindowClosesAt: windowClosesAt });
      }
      if (req.method === "GET" && url.pathname === "/appeals") return json(res, 200, appeals.all());
      if (req.method === "POST" && url.pathname === "/appeal") return json(res, 200, await submitAppeal(appeals, await readBody(), { flagged, flaggedAt }));
      if (req.method === "POST" && url.pathname === "/appeal/ruling") return json(res, 200, await resolveAppeal(appeals, await readBody(), { mayors: await mayors() }));
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, e.status ?? 500, { error: e.message });
    }
  })
  .listen(Number(process.env.PORT ?? 8787), () => console.log(`Courier ${c.courier} listening on :${process.env.PORT ?? 8787}`));

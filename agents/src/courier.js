#!/usr/bin/env node
// HTTP Courier. Env: COURIER_KEY, VAULT, CLAIMS_FILE (default out/claims.json), PORT (default 8787)
//   GET  /quote/:address  -> typed data to sign
//   POST /relay           -> { account, deadline, signature } -> { hash }
//   GET  /health          -> courier caps + expiry
import http from "node:http";
import fs from "node:fs";
import { createWalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevum, transport, publicClient as makePublic, requireChain } from "./config.js";
import { createCourier } from "./courier-core.js";

const claims = JSON.parse(fs.readFileSync(process.env.CLAIMS_FILE ?? "out/claims.json", "utf8"));
const publicClient = makePublic();
requireChain(await publicClient.getChainId());
const walletClient = createWalletClient({ account: privateKeyToAccount(process.env.COURIER_KEY), chain: aevum, transport: transport() });
const c = createCourier({ publicClient, walletClient, vault: process.env.VAULT, claims });

// Simple per-IP rate limit: 10 requests / minute.
const hits = new Map();
function limited(ip) {
  const t = Date.now();
  const arr = (hits.get(ip) ?? []).filter((x) => t - x < 60_000);
  arr.push(t);
  hits.set(ip, arr);
  return arr.length > 10;
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
};

http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return json(res, 204, {});
    if (limited(req.socket.remoteAddress)) return json(res, 429, { error: "slow down" });
    try {
      const url = new URL(req.url, "http://x");
      if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { courier: c.courier, ...(await c.state()) });
      if (req.method === "GET" && url.pathname.startsWith("/quote/")) return json(res, 200, await c.quote(url.pathname.split("/")[2]));
      if (req.method === "POST" && url.pathname === "/relay") {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 10_000) return json(res, 413, { error: "too large" });
        }
        return json(res, 200, await c.relay(JSON.parse(body)));
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, e.status ?? 500, { error: e.message });
    }
  })
  .listen(Number(process.env.PORT ?? 8787), () => console.log(`Courier ${c.courier} listening on :${process.env.PORT ?? 8787}`));

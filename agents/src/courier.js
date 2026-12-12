#!/usr/bin/env node
// HTTP Courier. Env: COURIER_KEY, VAULT, CLAIMS_FILE (default out/claims.json), PORT (default 8787)
//   GET  /quote/:address  -> typed data to sign
//   POST /relay           -> { account, deadline, signature } -> { hash }
//   GET  /health          -> courier caps + expiry
//   GET  /scout/:address  -> Scout reason + appeal status     GET /scout/stats -> false-positive counter
//   POST /appeal          -> flagged wallet's signed appeal    POST /appeal/ruling -> a Mayor's signed ruling
//   GET  /appeals         -> all appeals (public record)
//   GET  /review          -> wallets in Scout's review band, each with its Mayor decision (or null)
//   POST /review/decision -> one Mayor's signed approve/reject for a review-band wallet
//   GET  /city            -> city screen snapshot: wallets (claimed / flagged / citizen), Courier cap, agent feed
//                            Env VAULT_FROM_BLOCK: vault deploy block, so the feed does not scan the whole chain.
import http from "node:http";
import fs from "node:fs";
import { createWalletClient, isAddress, isHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  aevum,
  transport,
  publicClient as makePublic,
  requireChain,
  EXPLORER,
} from "./config.js";
import { createCourier } from "./courier-core.js";
import { vaultAbi } from "./vault.js";
import {
  createAppealStore,
  submitAppeal,
  resolveAppeal,
  scoutStats,
  APPEAL_WINDOW_SECONDS,
} from "./appeals.js";
import {
  createReviewStore,
  recordReviewDecision,
  reportRound,
  reviewFilePath,
} from "./review.js";
import { buildSnapshot, createCityFeed } from "./city.js";

const claims = JSON.parse(
  fs.readFileSync(process.env.CLAIMS_FILE ?? "out/claims.json", "utf8"),
);
const publicClient = makePublic();
requireChain(await publicClient.getChainId());
const walletClient = createWalletClient({
  account: privateKeyToAccount(process.env.COURIER_KEY),
  chain: aevum,
  transport: transport(),
});
const c = createCourier({
  publicClient,
  walletClient,
  vault: process.env.VAULT,
  claims,
});

// Scout accountability: flagged wallets + appeals (SCOUT_REPORT, APPEALS_FILE)
const scoutFile = process.env.SCOUT_REPORT ?? "out/scout-report.json";
const loadReport = () =>
  fs.existsSync(scoutFile)
    ? JSON.parse(fs.readFileSync(scoutFile, "utf8"))
    : { sybil: [], review: [] };
function reportContext(scout) {
  // Unix seconds when the flag list was published (publishedAt, else generatedAt)
  const flaggedAt =
    scout.publishedAt ??
    (scout.generatedAt
      ? Math.floor(Date.parse(scout.generatedAt) / 1000)
      : undefined);
  // A wallet a Mayor rejected after review is flagged at the rejection (`flaggedAt` on its sybil entry),
  // so its 10-day appeal window starts then, not at the report's publish time.
  const flaggedAtOf = new Map(
    (scout.sybil ?? [])
      .filter((s) => s.flaggedAt != null)
      .map((s) => [s.address.toLowerCase(), Number(s.flaggedAt)]),
  );
  const flaggedAtFor = (address) =>
    flaggedAtOf.get(String(address).toLowerCase()) ?? flaggedAt;
  const windowClosesAtFor = (address) => {
    const t = flaggedAtFor(address);
    return Number.isFinite(Number(t)) && t != null
      ? new Date((Number(t) + APPEAL_WINDOW_SECONDS) * 1000).toISOString()
      : null;
  };
  const flagged = new Map(
    (scout.sybil ?? []).map((s) => [s.address.toLowerCase(), s.reason]),
  );
  return { flagged, flaggedAtFor, windowClosesAtFor };
}
const appeals = createAppealStore(
  process.env.APPEALS_FILE ?? "out/appeals.json",
);
const reviews = createReviewStore(reviewFilePath());
const mayors = () =>
  Promise.all(
    [0, 1, 2].map((i) =>
      publicClient.readContract({
        address: process.env.VAULT,
        abi: vaultAbi,
        functionName: "mayors",
        args: [BigInt(i)],
      }),
    ),
  );
const currentRound = async () => Number((await c.state()).round);
const cityFeed = createCityFeed({
  publicClient,
  vault: process.env.VAULT,
  fromBlock: BigInt(process.env.VAULT_FROM_BLOCK ?? 0),
});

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
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
  });
  res.end(
    JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
  );
};

http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return json(res, 204, {});
    if (limited(req.socket.remoteAddress, req.method))
      return json(res, 429, { error: "slow down" });
    try {
      const url = new URL(req.url, "http://x");
      if (
        url.pathname.startsWith("/quote/") &&
        !isAddress(url.pathname.slice(7))
      )
        return json(res, 400, { error: "Invalid wallet" });
      if (req.method === "GET" && url.pathname === "/health")
        return json(res, 200, { courier: c.courier, ...(await c.state()) });
      if (req.method === "GET" && url.pathname.startsWith("/quote/"))
        return json(res, 200, await c.quote(url.pathname.split("/")[2]));
      const readBody = async () => {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 10_000)
            throw Object.assign(new Error("too large"), { status: 413 });
        }
        try {
          return JSON.parse(body);
        } catch {
          throw Object.assign(new Error("Expected JSON"), { status: 400 });
        }
      };
      if (req.method === "POST" && url.pathname === "/relay") {
        const payload = await readBody();
        if (
          !payload ||
          !isAddress(payload.account ?? "") ||
          !isHex(payload.signature) ||
          !Number.isSafeInteger(Number(payload.deadline))
        )
          return json(res, 400, { error: "Invalid claim request" });
        return json(res, 200, await c.relay(payload));
      }
      if (req.method === "GET" && url.pathname === "/scout/stats") {
        const round = await currentRound();
        const scout = loadReport();
        const { flagged } = reportContext(scout);
        if (reportRound(scout) !== round)
          return json(res, 409, { error: "Scout report out of date" });
        return json(res, 200, {
          round,
          ...scoutStats(appeals.all(), flagged.size, round),
        });
      }
      if (req.method === "GET" && url.pathname.startsWith("/scout/")) {
        const a = url.pathname.split("/")[2].toLowerCase();
        const round = await currentRound();
        const scout = loadReport();
        const { flagged, windowClosesAtFor } = reportContext(scout);
        if (reportRound(scout) !== round)
          return json(res, 409, { error: "Scout report out of date" });
        return json(res, 200, {
          round,
          flagged: flagged.has(a),
          reason: flagged.get(a) ?? null,
          appeal: appeals.find(a, round) ?? null,
          appealWindowClosesAt: windowClosesAtFor(a),
        });
      }
      if (req.method === "GET" && url.pathname === "/city") {
        await cityFeed.refresh();
        const head = cityFeed.head();
        const events = cityFeed.events().slice();
        const state = await c.state(head);
        if (!state.round)
          return json(res, 409, {
            code: "NO_PUBLISHED_ROUND",
            error: "No published round",
          });
        if (!state.synced)
          return json(res, 409, {
            error: "Allocation list does not match the active vault round",
          });
        return json(
          res,
          200,
          buildSnapshot({
            events,
            claims,
            scout: loadReport(),
            state,
            courier: c.courier,
            vault: process.env.VAULT,
            explorer: EXPLORER,
            head,
          }),
        );
      }
      if (req.method === "GET" && url.pathname === "/appeals")
        return json(res, 200, appeals.all());
      if (req.method === "POST" && url.pathname === "/appeal") {
        const body = await readBody();
        const round = await currentRound();
        const scout = loadReport();
        const { flagged, flaggedAtFor } = reportContext(scout);
        if (Number(body.round) !== round || reportRound(scout) !== round)
          return json(res, 409, {
            error: "Appeal does not match the active report",
          });
        return json(
          res,
          200,
          await submitAppeal(appeals, body, {
            flagged,
            flaggedAt: flaggedAtFor(body.wallet),
          }),
        );
      }
      if (req.method === "POST" && url.pathname === "/appeal/ruling")
        return json(
          res,
          200,
          await resolveAppeal(appeals, await readBody(), {
            mayors: await mayors(),
          }),
        );
      if (req.method === "GET" && url.pathname === "/review") {
        const report = loadReport(); // re-read so `review-cli apply` shows up without a restart
        const round = reportRound(report);
        return json(res, 200, {
          round,
          review: (report.review ?? []).map((r) => ({
            address: r.address,
            score: r.score,
            reason: r.reason,
            signals: r.signals,
            decision: reviews.find(r.address, round) ?? null,
          })),
          decisions: reviews.all().filter((d) => d.round === round),
        });
      }
      if (req.method === "POST" && url.pathname === "/review/decision") {
        const report = loadReport();
        return json(
          res,
          200,
          await recordReviewDecision(reviews, await readBody(), {
            mayors: await mayors(),
            review: report.review ?? [],
            round: reportRound(report),
          }),
        );
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, e.status ?? 500, { error: e.message });
    }
  })
  .listen(Number(process.env.PORT ?? 8787), () =>
    console.log(
      `Courier ${c.courier} listening on :${process.env.PORT ?? 8787}`,
    ),
  );

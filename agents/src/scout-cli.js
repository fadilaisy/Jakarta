#!/usr/bin/env node
// Usage: node src/scout-cli.js candidates.json out/scout-report.json
// candidates.json: [{ "address": "0x..", "amount": "100000" }, ...]
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { EXPLORER } from "./config.js";
import { lookupAll, clusterByFunder, verdicts, explain } from "./scout.js";

const [inFile = "candidates.json", outFile = "out/scout-report.json"] = process.argv.slice(2);
const candidates = JSON.parse(fs.readFileSync(inFile, "utf8"));
// Faucet and other shared, legitimate funders. Add more with SCOUT_IGNORE=0x..,0x..
const ignore = (process.env.SCOUT_IGNORE ?? "").split(",").filter(Boolean);

const records = await lookupAll(candidates.map((c) => c.address), { explorer: EXPLORER });
const clusters = clusterByFunder(records, { minCluster: Number(process.env.SCOUT_MIN_CLUSTER ?? 3), ignore });
const { clean, sybil } = verdicts(candidates, clusters);

let summary = null;
const hasKey = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN;
if (hasKey) {
  try {
    summary = await explain({ clusters, cleanCount: clean.length, sybilCount: sybil.length }, { client: new Anthropic() });
  } catch (e) {
    console.warn("LLM summary skipped:", e.message);
  }
}

const report = { generatedAt: new Date().toISOString(), publishedAt: Math.floor(Date.now() / 1000), clean, sybil, clusters, lookups: records, summary };
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(`Scout: ${clean.length} clean, ${sybil.length} flagged in ${clusters.length} clusters -> ${outFile}`);
if (summary) console.log("\n" + summary);

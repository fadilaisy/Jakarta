#!/usr/bin/env node
// Usage: node src/merkle-cli.js out/scout-report.json out/claims.json
import fs from "node:fs";
import { buildTree, toClaimsFile } from "./merkle.js";

const [inFile = "out/scout-report.json", outFile = "out/claims.json"] = process.argv.slice(2);
const report = JSON.parse(fs.readFileSync(inFile, "utf8"));
const file = toClaimsFile(buildTree(report.clean));
fs.writeFileSync(outFile, JSON.stringify(file, null, 2));
console.log(`root ${file.root}  total ${file.total}  (${Object.keys(file.claims).length} wallets) -> ${outFile}`);

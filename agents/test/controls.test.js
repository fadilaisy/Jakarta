import { it, expect } from "vitest";
import { auditList, buildTree, toClaimsFile } from "../src/merkle.js";
import { signalImpact } from "../src/risk.js";
import { buildSnapshot } from "../src/city.js";

const address = "0x" + "a1".repeat(20);
const entry = { address, amount: "100000" };

it("refuses repeated recipients and zero allocations", () => {
  expect(() => buildTree([entry, entry])).toThrow(/Duplicate/);
  expect(() => buildTree([{ ...entry, amount: "0" }])).toThrow(/Invalid/);
});
it("independently checks the proposal, total, and every proof", () => {
  const file = toClaimsFile(buildTree([entry]));
  expect(auditList(file).wallets).toBe(1);
  expect(() => auditList(file, { root: file.root, total: 1 })).toThrow(/root/);
  file.claims[address].proof.push(file.root);
  expect(() => auditList(file)).toThrow(/proof/);
});
it("shows the effect of each signal before clamping and leaves scores untouched", () => {
  const scored = [
    {
      score: 100,
      signals: [
        { id: "sharedFunder", points: 65 },
        { id: "sharedDestination", points: 65 },
      ],
    },
    {
      score: 25,
      signals: [
        { id: "longHistory", points: -15 },
        { id: "sharedFunder", points: 40 },
      ],
    },
  ];
  const result = signalImpact(scored);
  expect(result.baseline).toMatchObject({ clean: 1, flagged: 1 });
  expect(result.without.find((x) => x.id === "sharedFunder").changed).toBe(0);
  expect(result.without[0]).toMatchObject({
    id: "longHistory",
    changed: 1,
    review: 1,
  });
  expect(scored[0].score).toBe(100);
});
it("reports incomplete event history and ignores a superseded revoke or earlier Scout report", () => {
  const snapshot = buildSnapshot({
    state: { round: 2, expiry: 999n, paid: 50n, synced: true, total: 100n },
    courier: address,
    events: [
      { kind: "courier-revoked", courier: address },
      { kind: "courier-set", courier: address },
    ],
    claims: { claims: {} },
    scout: { round: 1, sybil: [entry] },
  });
  expect(snapshot.reconciliation.matches).toBe(false);
  expect(snapshot.courier.revoked).toBe(false);
  expect(snapshot.wallets).toHaveLength(0);
});

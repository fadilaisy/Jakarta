import { describe, it, expect } from "vitest";
import { claimersOf, consolidationClusters, planNextRound } from "../src/rounds.js";
import { tokenTransfersOut } from "../src/scout.js";

const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const SINK = A(0x51);

describe("claimersOf", () => {
  it("returns unique claimers of the given round only", () => {
    const ev = (round, account) => ({ eventName: "Claimed", args: { round: BigInt(round), account } });
    const out = claimersOf([ev(1, A(1)), ev(1, A(1)), ev(1, A(2)), ev(2, A(3)), { eventName: "Paused", args: {} }], 1);
    expect(out).toEqual([A(1), A(2)]);
  });
});

describe("consolidation (light D)", () => {
  const claimers = [1, 2, 3, 4, 5].map(A);
  it("flags claimers that all forward to one sink", () => {
    const t = [1, 2, 3].map((i) => ({ from: A(i), to: SINK, timestamp: 100 + i }));
    const c = consolidationClusters([...t, { from: A(4), to: A(0x99), timestamp: 100 }], claimers);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ sink: SINK, members: [A(1), A(2), A(3)] });
  });
  it("ignores non-claimers, ignored sinks, and slow spreads", () => {
    expect(consolidationClusters([A(7), A(8), A(9)].map((f) => ({ from: f, to: SINK, timestamp: 1 })), claimers)).toHaveLength(0);
    expect(consolidationClusters([1, 2, 3].map((i) => ({ from: A(i), to: SINK, timestamp: 1 })), claimers, { ignore: [SINK] })).toHaveLength(0);
    expect(consolidationClusters([1, 2, 3].map((i) => ({ from: A(i), to: SINK, timestamp: i * 3 * 86400 })), claimers)).toHaveLength(0);
  });
});

describe("planNextRound", () => {
  const prev = {
    clean: [1, 2, 3, 4, 5, 6].map((i) => ({ address: A(i) })),
    sybil: [{ address: A(0xf1), reason: "shared funder" }],
  };
  const plan = planNextRound({
    prev,
    claimed: [A(1), A(2), A(3), A(4), A(5)], // A(6) did not claim
    consolidation: [{ sink: SINK, members: [A(3), A(4), A(5)], spanSeconds: 120 }],
    newClean: [A(0x10), A(0xf1), A(1)], // A(0xf1) was flagged before; A(1) is already a citizen
    newSybil: [{ address: A(0xf2), reason: "shared funder" }],
    amount: "100000",
  });

  it("honest claimers become citizens, plus clean newcomers", () => {
    expect(plan.list).toEqual([
      { address: A(1), amount: "100000", status: "citizen" },
      { address: A(2), amount: "100000", status: "citizen" },
      { address: A(0x10), amount: "100000", status: "new" },
    ]);
  });
  it("claim data catches the consolidators", () => {
    expect(plan.newlyFlagged.map((f) => f.address)).toEqual([A(3), A(4), A(5)]);
    expect(plan.newlyFlagged[0].reason).toMatch(/sent its tUSD8 to/);
  });
  it("previously flagged stay out, and the report has before/after", () => {
    expect(plan.list.some((l) => l.address === A(0xf1))).toBe(false);
    expect(plan.before).toEqual({ clean: 6, flagged: 1 });
    expect(plan.after).toEqual({ clean: 3, flagged: 5, citizens: 2, newcomers: 1, reinstated: 0 });
    expect(plan.didNotClaim).toEqual([A(6)]);
  });
});

describe("tokenTransfersOut", () => {
  it("keeps only outgoing transfers after the round opened", async () => {
    const me = A(1);
    const fetchImpl = async (url) => {
      expect(url).toContain("action=tokentx");
      return { ok: true, json: async () => ({ result: [
        { from: A(9), to: me, value: "100000", timeStamp: "50" },
        { from: me, to: SINK, value: "100000", timeStamp: "40" },
        { from: me, to: SINK, value: "100000", timeStamp: "60" },
      ] }) };
    };
    const out = await tokenTransfersOut(me, { explorer: "x", token: A(0xaa), sinceTs: 45, fetchImpl });
    expect(out).toEqual([{ from: me, to: SINK, value: "100000", timestamp: 60 }]);
  });
});

describe("planNextRound with overturned appeals", () => {
  it("reinstates a Scout false positive and drops it from the flagged list", () => {
    const prev = { clean: [{ address: A(1) }], sybil: [{ address: A(0xf1), reason: "shared funder" }, { address: A(0xf2), reason: "shared funder" }] };
    const plan = planNextRound({ prev, claimed: [A(1)], consolidation: [], amount: "1", overturned: [A(0xf1)] });
    expect(plan.list.map((l) => [l.address, l.status])).toEqual([[A(1), "citizen"], [A(0xf1), "reinstated"]]);
    expect(plan.sybil.map((s) => s.address)).toEqual([A(0xf2)]);
    expect(plan.after.reinstated).toBe(1);
  });
});

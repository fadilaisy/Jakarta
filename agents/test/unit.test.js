import { describe, it, expect, vi } from "vitest";
import { keccak256, encodeAbiParameters } from "viem";
import { clusterByFunder, verdicts, firstFunder, explain } from "../src/scout.js";
import { buildTree, toClaimsFile } from "../src/merkle.js";
import { chunkRanges } from "../src/events.js";
import { requireChain } from "../src/config.js";

const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const FARM = A(0xfa);
const FAUCET = A(0xfc);

describe("Scout clustering", () => {
  const recs = [
    ...[1, 2, 3, 4].map((i) => ({ address: A(i), funder: FARM, fundedAt: 1000 + i * 60 })),
    ...[5, 6, 7].map((i) => ({ address: A(i), funder: FAUCET, fundedAt: 1000 })),
    { address: A(8), funder: A(0x88), fundedAt: 1000 },
    { address: A(9), funder: null, fundedAt: null },
  ];

  it("flags wallets sharing one funder", () => {
    const c = clusterByFunder(recs, { ignore: [FAUCET] });
    expect(c).toHaveLength(1);
    expect(c[0].funder).toBe(FARM);
    expect(c[0].members).toHaveLength(4);
  });

  it("ignores the faucet", () => {
    expect(clusterByFunder(recs, { ignore: [FAUCET] }).some((c) => c.funder === FAUCET)).toBe(false);
    expect(clusterByFunder(recs).some((c) => c.funder === FAUCET)).toBe(true);
  });

  it("does not flag funding spread over a long time", () => {
    const slow = [1, 2, 3].map((i) => ({ address: A(i), funder: FARM, fundedAt: i * 7 * 86400 }));
    expect(clusterByFunder(slow)).toHaveLength(0);
  });

  it("respects minCluster", () => {
    expect(clusterByFunder(recs, { ignore: [FAUCET], minCluster: 5 })).toHaveLength(0);
  });

  it("splits clean vs sybil with a reason", () => {
    const cands = [1, 2, 3, 4, 8, 9].map((i) => ({ address: A(i), amount: "100000" }));
    const { clean, sybil } = verdicts(cands, clusterByFunder(recs, { ignore: [FAUCET] }));
    expect(sybil.map((s) => s.address)).toEqual([1, 2, 3, 4].map(A));
    expect(sybil[0].reason).toMatch(/Funded by/);
    expect(clean.map((s) => s.address)).toEqual([A(8), A(9)]);
  });
});

describe("firstFunder (Blockscout API)", () => {
  it("picks the first inbound tx with value", async () => {
    const me = A(1);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        result: [
          { from: me, to: A(2), value: "5", timeStamp: "10" },
          { from: A(3), to: me, value: "0", timeStamp: "11" },
          { from: FARM, to: me, value: "1000", timeStamp: "12" },
        ],
      }),
    }));
    const r = await firstFunder(me, { explorer: "https://x", fetchImpl });
    expect(r).toEqual({ address: me, funder: FARM, fundedAt: 12 });
    expect(fetchImpl.mock.calls[0][0]).toContain("sort=asc");
  });

  it("returns null funder for never-funded wallets", async () => {
    const fetchImpl = async () => ({ ok: true, json: async () => ({ result: [] }) });
    expect((await firstFunder(A(1), { explorer: "x", fetchImpl })).funder).toBeNull();
  });
});

describe("Scout LLM summary", () => {
  it("is skipped without a client", async () => {
    expect(await explain({ clusters: [], cleanCount: 1, sybilCount: 0 })).toBeNull();
  });

  it("returns text and passes evidence only", async () => {
    const create = vi.fn(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "4 wallets share a funder." }] }));
    const out = await explain({ clusters: [{ funder: FARM, members: [A(1)] }], cleanCount: 2, sybilCount: 4 }, { client: { beta: { messages: { create } } } });
    expect(out).toBe("4 wallets share a funder.");
    const req = create.mock.calls[0][0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.messages[0].content).toContain(FARM);
  });

  it("returns null on refusal", async () => {
    const create = async () => ({ stop_reason: "refusal", content: [] });
    expect(await explain({ clusters: [], cleanCount: 0, sybilCount: 0 }, { client: { beta: { messages: { create } } } })).toBeNull();
  });
});

describe("Merkle list", () => {
  it("leaf matches AirdropVault.leaf()", () => {
    const tree = buildTree([{ address: A(1), amount: "100000" }]);
    const solidityLeaf = keccak256(keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [A(1), 100000n])));
    expect(tree.leafHash([A(1), "100000"])).toBe(solidityLeaf);
  });

  it("claims file has total and proofs", () => {
    const f = toClaimsFile(buildTree([1, 2, 3].map((i) => ({ address: A(i), amount: String(i * 100000) }))));
    expect(f.total).toBe("600000");
    expect(Object.keys(f.claims)).toHaveLength(3);
    expect(f.claims[A(2)].proof.length).toBeGreaterThan(0);
  });
});

describe("events", () => {
  it("chunks ranges at 1,000 blocks", () => {
    expect(chunkRanges(0n, 2500n)).toEqual([[0n, 999n], [1000n, 1999n], [2000n, 2500n]]);
    expect(chunkRanges(5n, 5n)).toEqual([[5n, 5n]]);
    for (const [f, t] of chunkRanges(17n, 9999n)) expect(t - f).toBeLessThan(1000n);
  });
});

describe("chain guard", () => {
  it("refuses anything but Aevum 44005", () => {
    expect(() => requireChain(1)).toThrow();
    expect(() => requireChain(44005)).not.toThrow();
  });
});

import { describe, it, expect } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { createAppealStore, submitAppeal, resolveAppeal, scoutStats, appealTypedData, rulingTypedData } from "../src/appeals.js";

const flaggedWallet = privateKeyToAccount("0x" + "f1".repeat(32));
const stranger = privateKeyToAccount("0x" + "e1".repeat(32));
const mayor = privateKeyToAccount("0x" + "a0".repeat(32));
const notMayor = privateKeyToAccount("0x" + "b0".repeat(32));
const flagged = new Map([[flaggedWallet.address.toLowerCase(), "Funded by 0xfarm with 7 others"]]);
const NOW = 1_800_000_000;
const deadline = NOW + 600;
const reason = "I funded this wallet from my own exchange account, here is my builder profile";

async function appeal(store, acct = flaggedWallet, r = reason) {
  const signature = await acct.signTypedData(appealTypedData({ wallet: acct.address, round: 1, reason: r, deadline }));
  return submitAppeal(store, { wallet: acct.address, round: 1, reason: r, deadline, signature }, { flagged, now: () => NOW });
}
const rule = async (store, decision, by = mayor) => {
  const signature = await by.signTypedData(rulingTypedData({ wallet: flaggedWallet.address, round: 1, decision, note: "checked" }));
  return resolveAppeal(store, { wallet: flaggedWallet.address, round: 1, decision, note: "checked", mayor: by.address, signature }, { mayors: [mayor.address] });
};

describe("Scout appeals", () => {
  it("a flagged wallet appeals with a free signature", async () => {
    const store = createAppealStore();
    const a = await appeal(store);
    expect(a).toMatchObject({ status: "open", round: 1, scoutReason: "Funded by 0xfarm with 7 others" });
  });

  it("rejects wallets that are not flagged, bad signatures, duplicates and short reasons", async () => {
    const store = createAppealStore();
    await expect(appeal(store, stranger)).rejects.toMatchObject({ status: 400 });
    await expect(appeal(store, flaggedWallet, "too short")).rejects.toMatchObject({ status: 400 });
    const sig = await stranger.signTypedData(appealTypedData({ wallet: flaggedWallet.address, round: 1, reason, deadline }));
    await expect(submitAppeal(store, { wallet: flaggedWallet.address, round: 1, reason, deadline, signature: sig }, { flagged, now: () => NOW })).rejects.toMatchObject({ status: 401 });
    await appeal(store);
    await expect(appeal(store)).rejects.toMatchObject({ status: 409 });
  });

  it("only a Mayor can rule, once", async () => {
    const store = createAppealStore();
    await appeal(store);
    await expect(rule(store, "overturned", notMayor)).rejects.toMatchObject({ status: 403 });
    const a = await rule(store, "overturned");
    expect(a).toMatchObject({ status: "overturned", ruledBy: mayor.address.toLowerCase() });
    await expect(rule(store, "upheld")).rejects.toMatchObject({ status: 409 });
  });

  it("counts false positives", async () => {
    const store = createAppealStore();
    await appeal(store);
    await rule(store, "overturned");
    expect(scoutStats(store.all(), 10, 1)).toEqual({ flagged: 10, appealed: 1, open: 0, upheld: 0, overturned: 1, falsePositiveRate: 0.1 });
    expect(scoutStats([], 0).falsePositiveRate).toBe(0);
  });
});

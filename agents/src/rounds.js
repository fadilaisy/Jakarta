// Town loop (B + light D).
// B: honest claimers of round N become "citizens" and are eligible for round N+1, with new opt-ins.
// Light D: Scout re-checks round N claimers using what they did with the tUSD8 (claim data),
//          and the report shows the before/after.

/** Pull round N claimers from vault Claimed events (already decoded by events.js). */
export function claimersOf(events, round) {
  return [...new Set(events.filter((e) => e.eventName === "Claimed" && Number(e.args.round) === Number(round)).map((e) => e.args.account.toLowerCase()))];
}

/**
 * Light D signal: "consolidation". Several round-N claimers forwarding their tUSD8 to the
 * same address soon after claiming looks like one farm collecting its payout.
 * @param {{from:string,to:string,timestamp:number}[]} transfers tUSD8 transfers out of claimers after the claim
 */
export function consolidationClusters(transfers, claimers, { minCluster = 3, maxSpanSeconds = 24 * 3600, ignore = [] } = {}) {
  const isClaimer = new Set(claimers.map((a) => a.toLowerCase()));
  const ignoreSet = new Set(ignore.map((a) => a.toLowerCase()));
  const byDest = new Map();
  for (const t of transfers) {
    const from = t.from.toLowerCase();
    const to = t.to.toLowerCase();
    if (!isClaimer.has(from) || ignoreSet.has(to) || from === to) continue;
    if (!byDest.has(to)) byDest.set(to, new Map());
    const m = byDest.get(to);
    if (!m.has(from) || m.get(from) > t.timestamp) m.set(from, t.timestamp); // first forward per claimer
  }
  const clusters = [];
  for (const [sink, m] of byDest) {
    if (m.size < minCluster) continue;
    const times = [...m.values()].sort((a, b) => a - b);
    const span = times.at(-1) - times[0];
    if (span > maxSpanSeconds) continue;
    clusters.push({ sink, members: [...m.keys()].sort(), spanSeconds: span });
  }
  return clusters.sort((a, b) => b.members.length - a.members.length);
}

/**
 * Build the round N+1 list and the before/after report.
 * @param {object} p
 * @param {{clean:{address:string}[], sybil:{address:string,reason:string}[]}} p.prev   round N Scout report
 * @param {string[]} p.claimed           round N claimers (from chain)
 * @param {{sink:string,members:string[]}[]} p.consolidation  light-D clusters over round N claimers
 * @param {{address:string,reason:string}[]} p.newSybil       Scout verdicts on the new opt-ins
 * @param {string[]} p.newClean          new opt-ins Scout passed
 * @param {string} p.amount              per-wallet amount for round N+1 (tUSD8 units)
 * @param {string[]} [p.overturned]      wallets whose appeal a Mayor upheld in their favour (Scout false positives)
 */
export function planNextRound({ prev, claimed, consolidation, newSybil = [], newClean = [], amount, overturned = [] }) {
  const reinstated = new Set(overturned.map((a) => a.toLowerCase()));
  const prevSybil = new Map(prev.sybil.filter((s) => !reinstated.has(s.address.toLowerCase())).map((s) => [s.address.toLowerCase(), s.reason]));
  const caught = new Map();
  for (const c of consolidation) {
    for (const m of c.members) {
      caught.set(m, `After claiming in the last round, sent its tUSD8 to ${c.sink} together with ${c.members.length - 1} other claimers within ${Math.round(c.spanSeconds / 60)} min`);
    }
  }

  const citizens = [];
  const newlyFlagged = [];
  for (const a of claimed) {
    if (caught.has(a)) newlyFlagged.push({ address: a, reason: caught.get(a), was: "citizen" });
    else if (!prevSybil.has(a)) citizens.push(a);
  }
  const citizenSet = new Set(citizens);
  const flaggedSet = new Set([...prevSybil.keys(), ...newlyFlagged.map((f) => f.address)]);
  const newcomers = newClean.map((a) => a.toLowerCase()).filter((a) => !citizenSet.has(a) && !flaggedSet.has(a));

  const back = [...reinstated].filter((a) => !citizenSet.has(a) && !newcomers.includes(a));
  const list = [
    ...citizens.map((address) => ({ address, amount, status: "citizen" })),
    ...newcomers.map((address) => ({ address, amount, status: "new" })),
    ...back.map((address) => ({ address, amount, status: "reinstated" })),
  ];
  const sybil = [
    ...prev.sybil.filter((s) => !reinstated.has(s.address.toLowerCase())).map((s) => ({ ...s, address: s.address.toLowerCase(), since: "earlier round" })),
    ...newlyFlagged.map((f) => ({ ...f, since: "this round (claim data)" })),
    ...newSybil.map((s) => ({ ...s, address: s.address.toLowerCase(), since: "this round (new opt-in)" })),
  ];
  const before = { clean: prev.clean.length, flagged: prev.sybil.length };
  const after = { clean: list.length, flagged: sybil.length, citizens: citizens.length, newcomers: newcomers.length, reinstated: back.length };
  const didNotClaim = prev.clean.map((c) => c.address.toLowerCase()).filter((a) => !claimed.includes(a));
  return { list, sybil, newlyFlagged, didNotClaim, before, after };
}

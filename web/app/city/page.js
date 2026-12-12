"use client";
// City screen, built from Figma page "6 · City screen" (frame 38:190) on the Foundation tokens.
// Data: GET /city on the Courier (vault events + claim list + Scout report), polled every 4 s.
// /city?sample=1 shows a sample town with a visible "Sample data" banner, for rehearsal without a chain.
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import TopBar from "../../components/TopBar";
import ScoutImpact from "../../components/ScoutImpact";
import MapView from "../../components/MapView";
import {
  Wallet,
  CircleCheck,
  ShieldAlert,
  Package,
  ArrowRight,
  Truck,
  Landmark,
  Factory,
  Activity,
  Radio,
} from "lucide-react";
import { short, tusd8, txUrl, addressUrl, wib } from "../../lib/aevum";
import { hasWallet, connect, onWalletChange } from "../../lib/wallet";
import {
  fetchCity,
  sampleCity,
  describe,
  AGENT_COLOR,
  POLL_MS,
} from "../../lib/city";

const fmt = (u) =>
  Number(tusd8(u ?? 0)).toLocaleString("en-US", { maximumFractionDigits: 6 });
const STATUS = {
  claimed: { glyph: "▮", label: "Claimed", tone: "claimed" },
  waiting: { glyph: "⌂", label: "Can claim", tone: "route" },
  flagged: { glyph: "✕", label: "Flagged by Scout", tone: "sybil" },
  review: { glyph: "?", label: "Mayor review", tone: "neutral" },
  "off-list": {
    glyph: "⌂",
    label: "Not on this round's list",
    tone: "neutral",
  },
};
const hhmm = (t) =>
  t
    ? new Date(t * 1000).toLocaleTimeString("en-GB", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

const icons = {
  Courier: Truck,
  Scout: ShieldAlert,
  Factory,
  Mayor: Landmark,
  Vault: Package,
};
function Stat({ icon: Icon, label, value, detail, tone }) {
  return (
    <div className="stat" data-tone={tone}>
      <div className="stat-icon">
        <Icon />
      </div>
      <div>
        <span>{label}</span>
        <strong>
          {value} <small>{detail}</small>
        </strong>
      </div>
    </div>
  );
}

function CityScreen({ sample }) {
  const [walletError, setWalletError] = useState("");
  const [demoStep, setDemoStep] = useState(0);
  const [agent, setAgent] = useState("All");
  const [demoWallet] = useState(() =>
    sample
      ? sampleCity().wallets.find((w) => w.status === "waiting").address
      : null,
  );
  function tryDemo() {
    if (demoStep === 0) {
      setMe(demoWallet);
      setDemoStep(1);
      return;
    }
    if (demoStep === 2) {
      setCity(sampleCity());
      setSelected(null);
      setMe(null);
      setDemoStep(0);
      return;
    }
    const amount = mine.amount,
      tx = "demo-delivery";
    const add = (v) => String(BigInt(v) + BigInt(amount));
    setAgent("All");
    setCity({
      ...city,
      wallets: city.wallets.map((w) =>
        w === mine ? { ...w, status: "claimed" } : w,
      ),
      courier: { ...city.courier, spent: add(city.courier.spent) },
      totals: {
        ...city.totals,
        claimed: city.totals.claimed + 1,
        delivered: add(city.totals.delivered),
      },
      feed: [
        {
          kind: "courier-delivery",
          account: me,
          amount,
          tx,
          time: Math.floor(Date.now() / 1000),
        },
        ...city.feed,
      ],
    });
    setDemoStep(2);
  }
  const [city, setCity] = useState(() => (sample ? sampleCity() : null));
  const [err, setErr] = useState("");
  const [me, setMe] = useState(null);
  const [selected, setSelected] = useState(null);
  const [towers, setTowers] = useState({ byTower: new Map(), names: [] });

  // Poll the Courier's /city snapshot (HTTP only; Aevum has no WebSocket RPC).
  useEffect(() => {
    if (sample) return;
    let stop = false,
      timer;
    const tick = async () => {
      try {
        const c = await fetchCity();
        if (!stop) {
          setCity(c);
          setErr("");
        }
      } catch (e) {
        if (!stop) setErr(e.message);
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [sample]);

  const refresh = useCallback(async () => {
    if (!hasWallet()) return;
    const [a] = await window.ethereum.request({ method: "eth_accounts" });
    setMe(a ?? null);
  }, []);
  useEffect(() => {
    if (!sample) {
      refresh().catch(() => {});
      return onWalletChange(refresh);
    }
  }, [refresh, sample]);
  const onConnect = async () => {
    setWalletError("");
    if (!hasWallet())
      return setWalletError(
        "No wallet found. Install MetaMask or another EVM wallet.",
      );
    try {
      setMe((await connect()).address);
    } catch (e) {
      setWalletError(e.shortMessage ?? e.message);
    }
  };

  const onSelect = useCallback((ti) => setSelected(ti), []);
  const onLayout = useCallback(
    (byTower, names) => setTowers({ byTower, names }),
    [],
  );
  const mine = useMemo(
    () => me && city?.wallets.find((w) => w.address === me.toLowerCase()),
    [me, city],
  );

  if (!city) {
    return (
      <>
        <TopBar active="City" address={me} onConnect={onConnect} />
        <main className="body fallback">
          <img src="/drop.svg" alt="" width="140" />
          <h1>
            {err === "NO_PUBLISHED_ROUND"
              ? "No published round"
              : err
                ? "The city is offline"
                : "Connecting to Aevum…"}
          </h1>
          {walletError && <p role="alert">{walletError}</p>}
          <p className="text" role="status">
            {err === "NO_PUBLISHED_ROUND"
              ? "The organizer hasn’t published a claim list yet. Explore the demo while you wait."
              : err
                ? `Waiting for the Courier service. We’ll retry automatically every four seconds.`
                : "Loading the city…"}
          </p>
          {err && (
            <a className="btn secondary" href="/city?sample=1">
              Try the wallet-free demo →
            </a>
          )}
        </main>
      </>
    );
  }

  const t = city.totals;
  const cap = BigInt(city.courier.cap || 0),
    spent = BigInt(city.courier.spent || 0);
  const pct = cap > 0n ? Number((spent * 1000n) / cap) / 10 : 0;
  const scoutLine = city.wallets.find((w) => w.status === "flagged");
  // Funded = Funded events (EIP-3009 fund); a vault minted to directly (local chain) falls back to the live round's total.
  const funded =
    BigInt(t.refilled || 0) > 0n ? t.refilled : (t.roundTotal ?? "0");
  const events = city.feed.map((e) => ({
    ...describe(e, city.courier.address),
    e,
  }));
  if (scoutLine)
    events.unshift({
      agent: "Scout",
      text: city.scoutSummary || t.flagged + " flagged wallets",
    });
  const filtered = events.filter((d) => agent === "All" || d.agent === agent);
  return (
    <>
      <TopBar
        active="City"
        address={me}
        onConnect={onConnect}
        sample={sample}
      />
      <main className="wrap dashboard">
        <div className="heading">
          <div>
            <h1>City overview</h1>
            <span className="round" data-testid="round-tag">
              Round {city.round}
            </span>
          </div>
          {sample ? (
            <strong className="sample" data-testid="sample-banner">
              Sample data · Off-chain demo
            </strong>
          ) : (
            <span className="sync">
              <Radio />
              {err
                ? "Last snapshot"
                : city.paused
                  ? "Paused"
                  : city.round
                    ? "Live · 4s updates"
                    : "Waiting for round"}
            </span>
          )}
        </div>
        {(err || walletError) && (
          <p role="alert" className="error">
            {walletError || "Courier unavailable. Showing the last snapshot."}
          </p>
        )}
        <section className="stats" aria-label="Round totals">
          <Stat icon={Wallet} label="Total wallets" value={t.wallets} />
          <Stat
            icon={CircleCheck}
            label="Claimed"
            value={t.claimed + " / " + t.eligible}
            tone="green"
          />
          <Stat
            icon={ShieldAlert}
            label="Scout flags"
            value={t.flagged}
            tone="orange"
          />
          <Stat
            icon={Package}
            label="Delivered"
            value={fmt(t.delivered)}
            detail="tUSD8"
            tone="blue"
          />
        </section>
        <div className="layout">
          <MapView
            city={city}
            me={me}
            selected={selected}
            onSelect={onSelect}
            onLayout={onLayout}
            towers={towers}
          />
          <aside>
            <section className="ccard ticket" data-testid="your-house">
              <img src="/drop.svg" alt="" width="115" />
              <div className="eyebrow">
                {sample ? "Demo claim" : "Your airdrop"}
              </div>
              {sample ? (
                <>
                  <h2>
                    {["Try a claim", "Ready to claim", "Delivered!"][demoStep]}
                  </h2>
                  <p className="text" aria-live="polite">
                    {
                      [
                        "Follow a sample wallet from eligibility to delivery. No signature needed.",
                        "Your sample wallet " +
                          short(me) +
                          " can claim " +
                          fmt(mine?.amount) +
                          " tUSD8.",
                        "Your window is lit. Find the delivery in the activity feed.",
                      ][demoStep]
                    }
                  </p>
                  <button className="btn primary" onClick={tryDemo}>
                    {
                      ["Find my wallet", "Simulate delivery", "Reset demo"][
                        demoStep
                      ]
                    }
                    <ArrowRight />
                  </button>
                </>
              ) : !me ? (
                <>
                  <h2>Check eligibility</h2>
                  <p className="text">
                    Connect your wallet to find your window and check your
                    claim.
                  </p>
                  <button className="btn primary" onClick={onConnect}>
                    <Wallet />
                    Connect wallet
                  </button>
                </>
              ) : (
                <>
                  <h2>{short(me)}</h2>
                  <p className="text">
                    <span>
                      {mine
                        ? STATUS[mine.status].label
                        : "Not listed this round"}
                    </span>
                    {mine &&
                      ["waiting", "claimed"].includes(mine.status) &&
                      " · " + fmt(mine.amount) + " tUSD8"}
                    {mine?.citizen && " · Citizen"}
                  </p>
                  {mine?.reason && mine.status !== "claimed" && (
                    <p className="hint">{mine.reason}</p>
                  )}
                  <a
                    className="btn primary"
                    href={
                      mine?.claimTx ? "/verify?tx=" + mine.claimTx : "/claim"
                    }
                  >
                    {mine?.claimTx
                      ? "Verify delivery →"
                      : mine?.status === "waiting"
                        ? "Claim gasless"
                        : mine?.status === "flagged"
                          ? "Review appeal options"
                          : "Check claim"}
                  </a>
                </>
              )}
            </section>
            <section className="ccard" data-testid="courier-role">
              <h2>
                <Truck />
                Courier limits
              </h2>
              {city.courier.revoked && (
                <span className="error">Courier revoked</span>
              )}
              <div className="meter-head">
                Spend cap used <b>{pct}%</b>
              </div>
              <div
                className="meter"
                role="meter"
                aria-label="Spend cap used"
                aria-valuenow={Math.min(100, pct)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <b style={{ width: Math.min(100, pct) + "%" }} />
              </div>
              <div className="hint">
                {fmt(spent)} of {fmt(cap)} tUSD8
              </div>
              <div className="pair">
                Per claim <b>{fmt(city.courier.perClaimCap)} tUSD8 max</b>
              </div>
              <div className="pair">
                Vault funding <b>{fmt(funded)} tUSD8</b>
              </div>
              {city.reconciliation && (
                <div className="pair">
                  Block {city.head}
                  <b>
                    {city.reconciliation.matches
                      ? "Claims match vault"
                      : "Check event history"}
                  </b>
                </div>
              )}
              {city.courier.expiry > 0 && (
                <div className="pair">
                  Expires <b>{wib(city.courier.expiry)}</b>
                </div>
              )}
            </section>
          </aside>
        </div>
        <ScoutImpact impact={city.impact} />
        <section id="activity" className="ccard" data-testid="feed">
          <div className="toolbar">
            <h2>
              <Activity />
              Agent activity
            </h2>
            <select
              aria-label="Filter activity"
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
            >
              {[
                "All",
                ...new Set(events.map((d) => d.agent)),
                ...(agent === "All" || events.some((d) => d.agent === agent)
                  ? []
                  : [agent]),
              ].map((a) => (
                <option key={a} value={a}>
                  {a === "All" ? "All agents" : a}
                </option>
              ))}
            </select>
          </div>
          <ul className="feed">
            {filtered.map(({ agent, text, e }, i) => {
              const Icon = icons[agent];
              return (
                <li key={i}>
                  <b
                    style={{
                      color:
                        agent === "Factory" ? "#895100" : AGENT_COLOR[agent],
                    }}
                  >
                    <Icon />
                    {agent}
                  </b>
                  <span>{text}</span>
                  <small>
                    {e?.time ? hhmm(e.time) + " WIB" : "Round " + city.round}
                  </small>
                  {e &&
                  !sample &&
                  ["claim", "courier-delivery"].includes(e.kind) ? (
                    <a href={"/verify?tx=" + e.tx}>Verify delivery →</a>
                  ) : e && !sample ? (
                    <a href={txUrl(e.tx)} target="_blank" rel="noreferrer">
                      {short(e.tx)} ↗
                    </a>
                  ) : (
                    <small>{sample ? "Demo" : "Report"}</small>
                  )}
                </li>
              );
            })}
          </ul>
          {!filtered.length && <p className="text">No events yet.</p>}
        </section>
      </main>
      <footer className="foot wrap">
        Only tUSD8 on QDay Aevum testnet (chain 44005). Citizen ★ is list status
        for the next round, not a token.
        {city.vault && !city.sample && (
          <>
            {" "}
            Vault{" "}
            <a href={addressUrl(city.vault)} target="_blank" rel="noreferrer">
              {short(city.vault)} ↗
            </a>
          </>
        )}
      </footer>
    </>
  );
}

function CityMode() {
  const sample = useSearchParams().get("sample") === "1";
  return <CityScreen key={String(sample)} sample={sample} />;
}
export default function CityPage() {
  return (
    <Suspense fallback={null}>
      <CityMode />
    </Suspense>
  );
}

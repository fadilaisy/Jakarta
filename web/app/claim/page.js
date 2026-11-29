"use client";
// Screen 02 "Wallet claim (gasless)" from the Figma wireframe.
// Flow: connect -> check eligibility (Courier /quote) -> preview + sign EIP-712 Claim -> Courier relays -> confirmed.
import { useCallback, useEffect, useState } from "react";
import TopBar from "../../components/TopBar";
import MiniHouse from "../../components/MiniHouse";
import { short, tusd8, txUrl, addressUrl, wib, clock } from "../../lib/aevum";
import { hasWallet, connect, switchToAevum, signClaim, onWalletChange } from "../../lib/wallet";
import { quote as getQuote, relay, reviveTypedData, savePending, loadPending, clearPending } from "../../lib/courier";

const AEVUM = 44005;

function KV({ k, v, testid }) {
  return (
    <div className="kv">
      <span className="k">{k}</span>
      <span className="v" data-testid={testid}>{v}</span>
    </div>
  );
}

function Step({ done, label, meta }) {
  return (
    <div className="step" data-done={String(!!done)}>
      <span className="dot" data-done={String(!!done)} />
      <span className="label">{label}</span>
      <span className="meta">{meta}</span>
    </div>
  );
}

export default function ClaimPage() {
  const [wallet, setWallet] = useState(null); // { address, chainId }
  const [q, setQ] = useState(null); // Courier quote
  const [phase, setPhase] = useState("idle"); // idle | ready | review | signing | relaying | done | not-eligible | claimed | paused | expired | error
  const [err, setErr] = useState("");
  const [t, setT] = useState({}); // timeline: signedAt, pickedAt, hash, block

  const refresh = useCallback(async () => {
    if (!hasWallet()) return;
    const accounts = await window.ethereum.request({ method: "eth_accounts" });
    if (!accounts.length) return setWallet(null);
    const chainId = Number(await window.ethereum.request({ method: "eth_chainId" }));
    setWallet({ address: accounts[0], chainId });
  }, []);

  useEffect(() => {
    refresh();
    return onWalletChange(refresh);
  }, [refresh]);

  // Check eligibility whenever the wallet or network changes.
  useEffect(() => {
    if (!wallet || wallet.chainId !== AEVUM) return;
    let stop = false;
    (async () => {
      setErr("");
      try {
        const res = await getQuote(wallet.address);
        if (stop) return;
        setQ(res);
        if (!res.eligible) return setPhase("not-eligible");
        if (res.claimed) return setPhase("claimed");
        const pending = loadPending();
        if (pending?.account?.toLowerCase() === wallet.address.toLowerCase()) return setPhase("paused");
        setPhase("ready");
      } catch (e) {
        if (!stop) {
          setErr(`Can't reach the Courier: ${e.message}`);
          setPhase("error");
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [wallet]);

  async function onConnect() {
    if (!hasWallet()) return setErr("No wallet found. Install MetaMask or another EVM wallet.");
    try {
      setWallet(await connect());
    } catch (e) {
      setErr(e.shortMessage ?? e.message);
    }
  }

  async function deliver(payload) {
    setPhase("relaying");
    setT((x) => ({ ...x, pickedAt: clock() }));
    try {
      const res = await relay(payload);
      clearPending();
      setT((x) => ({ ...x, hash: res.hash, block: res.blockNumber }));
      setPhase("done");
    } catch (e) {
      if (e.status === 503) {
        savePending(payload);
        return setPhase("paused");
      }
      if (/expired/i.test(e.message)) return setPhase("expired");
      if (/already|claimed/i.test(e.message)) return setPhase("claimed");
      setErr(e.message);
      setPhase("error");
    }
  }

  async function onSign() {
    setErr("");
    setPhase("signing");
    try {
      // Fresh quote so the deadline is new (covers "Sign again" too).
      const fresh = await getQuote(wallet.address);
      setQ(fresh);
      const signature = await signClaim(wallet.address, reviveTypedData(fresh.typedData));
      setT({ signedAt: clock() });
      await deliver({ account: wallet.address, deadline: fresh.deadline, signature });
    } catch (e) {
      if (e.code === 4001 || /reject|denied/i.test(e.message)) {
        setPhase("review");
        return setErr("You rejected the signature. Nothing was sent.");
      }
      setErr(e.shortMessage ?? e.message);
      setPhase("review");
    }
  }

  async function onRetryPending() {
    const p = loadPending();
    if (!p) return setPhase("ready");
    if (Number(p.deadline) < Date.now() / 1000) {
      clearPending();
      return setPhase("expired");
    }
    await deliver(p);
  }

  const wrongNetwork = wallet && wallet.chainId !== AEVUM;
  const msg = q?.typedData?.message;
  const amount = q?.amount ?? msg?.amount;
  const step = phase === "done" || phase === "relaying" ? 3 : ["review", "signing"].includes(phase) ? 2 : 1;

  return (
    <>
      <TopBar active="Claim" address={wallet?.address} onConnect={onConnect} />
      <main className="body">
        <div>
          <h1 className="h1">Claim your tUSD8</h1>
          <p className="lede">You sign a message. The Courier sends the transaction and pays the gas. You need 0 tQDAY.</p>
        </div>

        <div className="row3">
          {/* 1 · Check eligibility */}
          <section className="card" data-active={String(step === 1)} aria-label="Step 1: Check eligibility">
            <h2 className="h2">1 · Check eligibility</h2>
            <span className="tag">Step 1 of 3</span>
            <KV k="Connected wallet" v={wallet ? short(wallet.address) : "Not connected"} testid="wallet" />
            <KV k="Network" v={wrongNetwork ? `Wrong network (${wallet.chainId})` : "QDay Aevum testnet (44005)"} />
            <div className="kv">
              <span className="k">In Merkle list</span>
              <span className="v" style={{ fontWeight: 400 }}>
                {q && !wrongNetwork ? (
                  <span className="tag light" data-testid="eligibility">{q.eligible ? "✓ Eligible" : "✕ Not eligible"}</span>
                ) : (
                  "—"
                )}
              </span>
            </div>
            <KV k="Amount" v={amount ? `${tusd8(amount)} tUSD8` : "—"} testid="amount" />
            <KV k="Gas you pay" v="0 tQDAY" />
            {!wallet ? (
              <button className="btn primary block" onClick={onConnect}>Connect wallet</button>
            ) : wrongNetwork ? (
              <button className="btn primary block" onClick={() => switchToAevum().then(refresh).catch((e) => setErr(e.message))}>
                Switch to Aevum testnet
              </button>
            ) : (
              <button className="btn primary block" disabled={phase !== "ready"} onClick={() => setPhase("review")}>
                Sign claim (no gas)
              </button>
            )}
            {err && step === 1 && <p className="error" role="alert">{err}</p>}
          </section>

          {/* 2 · Sign in wallet */}
          <section className="card" data-active={String(step === 2)} aria-label="Step 2: Sign in wallet">
            <h2 className="h2">2 · Sign in wallet</h2>
            <span className="tag">Step 2 of 3</span>
            <div className="request">
              <p className="title">Signature request (no gas)</p>
              {amount && (
                <p className="plain" data-testid="plain-line">
                  This lets the Courier deliver {Number(tusd8(amount))} tUSD8 to you. You pay no gas.
                </p>
              )}
              <KV k="Type" v="Claim (EIP-712 typed data)" />
              <KV k="Contract" v={q?.typedData ? `AirdropVault ${short(q.typedData.domain.verifyingContract)}` : "AirdropVault"} />
              <KV k="account" v={msg ? `${short(msg.account)} (you)` : "—"} />
              <KV k="amount" v={msg ? `${msg.amount} (${Number(tusd8(msg.amount))} tUSD8)` : "—"} />
              <KV k="relayer" v={msg ? `Courier ${short(msg.courier, 2, 2)}` : "—"} />
              <KV k="deadline" v={msg ? wib(msg.deadline) : "—"} />
              <KV k="round" v={msg ? String(msg.round) : "—"} />
              {(phase === "review" || phase === "signing") && (
                <div className="btns">
                  <button className="btn secondary" onClick={() => { setErr(""); setPhase("ready"); }} disabled={phase === "signing"}>Reject</button>
                  <button className="btn primary" onClick={onSign} disabled={phase === "signing"}>
                    {phase === "signing" ? "Check your wallet…" : "Sign"}
                  </button>
                </div>
              )}
            </div>
            {err && step === 2 && <p className="error" role="alert">{err}</p>}
            <p className="hint">Your wallet shows the same fields. Signing is free and sends no transaction.</p>
          </section>

          {/* 3 · Courier delivers */}
          <section className="card" data-active={String(step === 3)} aria-label="Step 3: Courier delivers">
            <h2 className="h2">3 · Courier delivers</h2>
            <span className="tag">Step 3 of 3</span>
            <Step done={t.signedAt} label="Signed" meta={t.signedAt} />
            <Step done={t.pickedAt} label="Courier picked it up" meta={t.pickedAt} />
            <Step
              done={t.hash}
              label="Sent to chain"
              meta={t.hash && <a href={txUrl(t.hash)} target="_blank" rel="noreferrer">tx {short(t.hash)} ↗</a>}
            />
            <Step done={t.block} label="Confirmed" meta={t.block && `block ${Number(t.block).toLocaleString("en-US")}`} />
            <div className="mini-city">
              <span className="caption">Your house in the city</span>
              <MiniHouse lit={phase === "done" || phase === "claimed"} />
            </div>
            <div className="btns">
              <a className="btn secondary" href={t.hash ? txUrl(t.hash) : wallet ? addressUrl(wallet.address) : "#"} target="_blank" rel="noreferrer" aria-disabled={!wallet}>
                View in explorer ↗
              </a>
              <a className="btn secondary" href="/">Back to city</a>
            </div>
          </section>
        </div>

        {/* Other states (only the one that applies is shown) */}
        {phase === "not-eligible" && (
          <section className="card state" data-testid="state-not-eligible">
            <h2 className="h2">Not eligible</h2>
            <p className="text">This wallet is not in the approved list.</p>
            <a className="btn secondary" style={{ alignSelf: "flex-start" }} href={`/scout#${wallet?.address?.toLowerCase()}`}>See Scout reason →</a>
          </section>
        )}
        {phase === "claimed" && (
          <section className="card state" data-testid="state-claimed">
            <h2 className="h2">Already claimed</h2>
            <p className="text">
              {t.hash ? <a href={txUrl(t.hash)} target="_blank" rel="noreferrer">tx {short(t.hash)} ↗</a> : <a href={addressUrl(wallet?.address)} target="_blank" rel="noreferrer">See your wallet in the explorer ↗</a>}
            </p>
          </section>
        )}
        {phase === "paused" && (
          <section className="card state" data-testid="state-paused">
            <h2 className="h2">Courier paused</h2>
            <p className="text">Courier was revoked or hit its cap. Your signature is saved; it will be sent when the Courier is back.</p>
            <button className="btn secondary" style={{ alignSelf: "flex-start" }} onClick={onRetryPending}>Try again</button>
          </section>
        )}
        {phase === "expired" && (
          <section className="card state" data-testid="state-expired">
            <h2 className="h2">Signature expired</h2>
            <p className="text">The signature's deadline passed. Sign again.</p>
            <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={() => setPhase("review")}>Sign again</button>
          </section>
        )}
        {phase === "error" && (
          <section className="card state" data-testid="state-error">
            <h2 className="h2">Something went wrong</h2>
            <p className="error" role="alert">{err}</p>
          </section>
        )}
      </main>
    </>
  );
}

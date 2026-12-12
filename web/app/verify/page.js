"use client";
import { useEffect, useState } from "react";
import { BadgeCheck, ArrowRight, Download, ScanLine, Copy } from "lucide-react";
import TopBar from "../../components/TopBar";
import { verifySettlement } from "../../lib/settlement.mjs";
import { short, txUrl, addressUrl, wib } from "../../lib/aevum";

export default function Verify() {
  const [hash, setHash] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const tx = new URLSearchParams(location.search).get("tx");
    if (tx) {
      setHash(tx);
      check(tx);
    }
  }, []);
  async function check(tx) {
    setBusy(true);
    setReceipt(null);
    setError("");
    setCopied(false);
    try {
      const result = await verifySettlement(tx);
      setReceipt(result);
      history.replaceState(null, "", "/verify?tx=" + tx);
    } catch (e) {
      setError(e.shortMessage || e.message);
    } finally {
      setBusy(false);
    }
  }
  const r = receipt;
  const local = r?.network === "Local rehearsal";
  return (
    <>
      <TopBar active="Verify" />
      <main className="wrap verify">
        <div className="eyebrow">Payment verification</div>
        <h1>Trace a delivery</h1>
        <p className="lede">
          Match the vault claim to the tUSD8 transfer directly through RPC. No
          wallet connection required.
        </p>
        <form
          className="verify-form"
          onSubmit={(e) => {
            e.preventDefault();
            check(hash.trim());
          }}
        >
          <ScanLine />
          <input
            aria-label="Transaction hash"
            required
            disabled={busy}
            value={hash}
            onChange={(e) => {
              setHash(e.target.value);
              setReceipt(null);
              setError("");
            }}
            placeholder="0x… transaction hash"
          />
          <button className="btn primary" disabled={busy}>
            {busy ? "Checking…" : "Verify"}
            <ArrowRight />
          </button>
        </form>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!r && !busy && !error && (
          <section className="card">
            <h2>What gets checked?</h2>
            <p>
              The transaction must succeed on chain 44005 at the configured
              vault. Its claim and token transfer must agree on the recipient
              and amount.
            </p>
            <a href="/city#activity">Find a claim in agent activity →</a>
          </section>
        )}
        {r && (
          <section className="card proof-ticket" data-testid="receipt">
            <div className="toolbar">
              <h2>
                <BadgeCheck />
                Transfer verified
              </h2>
              <span className="round">{r.network}</span>
            </div>
            <h1>{r.amount} tUSD8</h1>
            <p className="hint">
              Round {r.round} · Block {r.block} · {wib(r.timestamp)}
            </p>
            {[
              ["Recipient", r.account],
              ["Gas payer", r.payer],
              ["Vault", r.vault],
              ["Token", r.token],
            ].map(([label, a]) => (
              <div className="pair" key={label}>
                {label}
                {local ? (
                  <code>{short(a, 7, 6)}</code>
                ) : (
                  <a href={addressUrl(a)}>{short(a, 7, 6)} ↗</a>
                )}
              </div>
            ))}
            <div className="pair">
              Network fee<b>{r.fee} tQDAY</b>
            </div>
            <div className="pair">
              Recipient paid<b>{r.gasless ? "0" : r.fee} tQDAY</b>
            </div>
            <div className="btns">
              <a
                className="btn primary"
                download={"receipt-" + r.hash + ".json"}
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify(r, null, 2))
                }
              >
                <Download />
                Receipt
              </a>
              <button
                className="btn secondary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(location.href);
                    setCopied(true);
                  } catch {
                    setError("Copy the URL from your address bar.");
                  }
                }}
              >
                <Copy />
                {copied ? "Copied" : "Copy link"}
              </button>
              {!local && <a href={txUrl(r.hash)}>Explorer ↗</a>}
            </div>
          </section>
        )}
      </main>
    </>
  );
}

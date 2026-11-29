import Link from "next/link";
import { short } from "../lib/aevum";

const NAV = ["City", "Claim", "Scout", "Mayor", "Courier"];

export default function TopBar({ active, address, onConnect }) {
  return (
    <header className="topbar">
      <Link className="brand" href="/">Drop City</Link>
      <nav style={{ display: "contents" }}>
        {NAV.map((n) =>
          n === "Claim" ? (
            <Link key={n} className="nav" href="/claim" aria-current={active === n ? "page" : undefined}>{n}</Link>
          ) : (
            <span key={n} className="nav" title="Coming soon">{n}</span>
          ),
        )}
      </nav>
      <div className="spacer" />
      <span className="network">● Aevum testnet 44005</span>
      <button className="wallet" onClick={onConnect}>{address ? short(address) : "Connect wallet"}</button>
    </header>
  );
}

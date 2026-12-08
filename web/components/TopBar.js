import Link from "next/link";
import { short } from "../lib/aevum";

const NAV = ["City", "Claim", "Scout", "Mayor", "Courier"];
// Scout, Mayor and Courier have their own screens in Figma; for the hackathon their live data sits on the City screen.
const LINKS = { City: "/city", Claim: "/claim" };

export default function TopBar({ active, address, onConnect }) {
  return (
    <header className="topbar">
      <Link className="brand" href="/">Drop City</Link>
      <nav style={{ display: "contents" }}>
        {NAV.map((n) =>
          LINKS[n] ? (
            <Link key={n} className="nav" href={LINKS[n]} aria-current={active === n ? "page" : undefined}>{n}</Link>
          ) : (
            <span key={n} className="nav" title="Shown on the City screen for now">{n}</span>
          ),
        )}
      </nav>
      <div className="spacer" />
      <span className="network">● Aevum testnet 44005</span>
      <button className="wallet" onClick={onConnect}>{address ? short(address) : "Connect wallet"}</button>
    </header>
  );
}

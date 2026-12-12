import Link from "next/link";
import {
  Map,
  PackageOpen,
  Activity,
  Wallet,
  Layers,
  BadgeCheck,
} from "lucide-react";
import { short, LOCAL_RPC } from "../lib/aevum";

export default function TopBar({ active, address, onConnect, sample = false }) {
  const city = sample ? "/city?sample=1" : "/city";
  return (
    <header>
      <div className="topbar wrap">
        <Link className="brand" href={city}>
          <Layers size={29} strokeWidth={3} />
          Drop City
        </Link>
        <nav>
          <Link
            className="nav"
            href={city}
            aria-current={active === "City" ? "page" : undefined}
          >
            <Map />
            City map
          </Link>
          <Link
            className="nav"
            href="/claim"
            aria-current={active === "Claim" ? "page" : undefined}
          >
            <PackageOpen />
            Claim
          </Link>
          <a className="nav" href={city + "#activity"}>
            <Activity />
            Activity
          </a>
          <Link
            className="nav"
            href="/verify"
            aria-current={active === "Verify" ? "page" : undefined}
          >
            <BadgeCheck />
            Verify
          </Link>
        </nav>
        <span className="network">
          {LOCAL_RPC ? "Local rehearsal" : "Aevum testnet"}
        </span>
        {active === "Verify" ? (
          <Link href="/claim" className="wallet">
            Claim →
          </Link>
        ) : sample ? (
          <a className="wallet" href="/city">
            Exit demo ↗
          </a>
        ) : address ? (
          <a className="wallet" href="/claim">
            <Wallet />
            {short(address)}
          </a>
        ) : (
          <button className="wallet" onClick={onConnect}>
            <Wallet />
            Connect wallet
          </button>
        )}
      </div>
    </header>
  );
}

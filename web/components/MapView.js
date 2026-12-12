"use client";
import { useState, useRef } from "react";
import {
  Plus,
  Minus,
  Scan,
  Building2,
  List,
  Search,
  X,
  Star,
  Square,
  Diamond,
  LocateFixed,
} from "lucide-react";
import CityCanvas from "./CityCanvas";
import { short, addressUrl, txUrl } from "../lib/aevum";

const labels = {
  claimed: "Claimed",
  waiting: "Can claim",
  flagged: "Flagged by Scout",
  review: "Mayor review",
  "off-list": "Off list",
};
export default function MapView({
  city,
  me,
  selected,
  onSelect,
  onLayout,
  towers,
}) {
  const [list, setList] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [zoom, setZoom] = useState(1);
  const viewport = useRef(null);
  function scale(n) {
    const v = viewport.current;
    const x = ((v.scrollLeft + v.clientWidth / 2) * n) / zoom,
      y = ((v.scrollTop + v.clientHeight / 2) * n) / zoom;
    setZoom(n);
    requestAnimationFrame(() =>
      v.scrollTo(x - v.clientWidth / 2, y - v.clientHeight / 2),
    );
  }
  const mine = [...towers.byTower].find(([, ws]) =>
    ws.some((w) => w.address === me?.toLowerCase()),
  );
  const rows = (
    list ? city.wallets : towers.byTower.get(selected) || []
  ).filter(
    (w) =>
      !list ||
      ((!status || w.status === status) &&
        w.address.includes(query.trim().toLowerCase())),
  );
  return (
    <section className="atlas" aria-label="City explorer">
      <div className="toolbar">
        <h2>
          <Building2 />
          City explorer
        </h2>
        <div className="switch">
          {[false, true].map((v, i) => (
            <button
              key={i}
              aria-pressed={v === list}
              onClick={() => {
                setList(v);
                onSelect(null);
              }}
            >
              {v ? (
                <>
                  <List />
                  Wallets
                </>
              ) : (
                "Map"
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="city" data-testid="city" hidden={list}>
        <div className="viewport" ref={viewport}>
          <div
            className="scene"
            style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}
          >
            <CityCanvas
              city={city}
              me={me}
              selected={selected}
              onSelect={onSelect}
              onLayout={onLayout}
            />
          </div>
        </div>
        <div className="zoom">
          <button
            aria-label="Zoom in"
            disabled={zoom >= 3}
            onClick={() => scale(zoom + 0.5)}
          >
            <Plus />
          </button>
          <button
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => scale(zoom - 0.5)}
          >
            <Minus />
          </button>
          <button aria-label="Reset map" onClick={() => scale(1)}>
            <Scan />
          </button>
          {mine && (
            <button
              aria-label="My tower"
              onClick={() => {
                scale(1);
                onSelect(mine[0]);
              }}
            >
              <LocateFixed />
            </button>
          )}
        </div>
        <div className="mapnote">Select a tower to inspect wallets</div>
      </div>
      {list && (
        <div className="filters">
          <Search />
          <input
            aria-label="Search wallet"
            placeholder="Search address"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Filter status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(labels).map(([v, k]) => (
              <option key={v} value={v}>
                {k}
              </option>
            ))}
          </select>
        </div>
      )}
      {(list || selected != null) && (
        <div
          className={list ? "directory" : "popover"}
          data-testid="tower-panel"
          onKeyDown={(e) => {
            if (e.key === "Escape") onSelect(null);
          }}
        >
          <h2>
            {list
              ? rows.length + " wallets"
              : towers.names[selected] + " tower"}
            {!list && (
              <button aria-label="Close" onClick={() => onSelect(null)}>
                <X />
              </button>
            )}
          </h2>
          <ul className="wlist">
            {rows.map((w) => (
              <li key={w.address}>
                <div className="entry">
                  {city.sample ? (
                    <code>{short(w.address)}</code>
                  ) : (
                    <a
                      href={addressUrl(w.address)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {short(w.address)} ↗
                    </a>
                  )}
                  {w.citizen && (
                    <Star size={14} aria-label="Citizen" color="#ad6b00" />
                  )}
                  <span data-status={w.status}>{labels[w.status]}</span>
                </div>
                {w.reason && w.status !== "claimed" && (
                  <p className="hint" data-testid="scout-reason">
                    {w.reason}
                  </p>
                )}
                {!city.sample && w.claimTx && (
                  <a className="hint" href={txUrl(w.claimTx)}>
                    Transaction ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
          {!rows.length && (
            <p className="text">
              {list ? "No matching wallets." : "No wallets in this tower."}
            </p>
          )}
        </div>
      )}
      {!list && (
        <div className="legend">
          <span>
            <Square fill="#ffe451" />
            Claimed
          </span>
          <span>
            <Square fill="#8586ac" />
            Waiting
          </span>
          <span>
            <Diamond fill="#ff8546" />
            Flagged
          </span>
          <span>
            <Star fill="#ffc368" />
            Citizen
          </span>
        </div>
      )}
    </section>
  );
}

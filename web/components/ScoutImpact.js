"use client";
import { useState } from "react";
import { ScanSearch } from "lucide-react";

const names = {
  sharedFunder: "Shared funding source",
  sharedDestination: "Shared destination",
  sameTiming: "Similar timing",
  sameBehaviour: "Matching activity",
  freshWallet: "New wallet",
  longHistory: "Long wallet history",
};

export default function ScoutImpact({ impact }) {
  const [signal, setSignal] = useState("");
  if (!impact?.without?.length) return null;
  const scenario =
    impact.without.find((row) => row.id === signal) ?? impact.without[0];
  return (
    <section className="ccard impact" aria-label="Scout sensitivity">
      <div className="toolbar">
        <h2>
          <ScanSearch />
          What drives Scout’s flags?
        </h2>
        <label>
          Exclude{" "}
          <select
            aria-label="Exclude signal"
            value={scenario.id}
            onChange={(e) => setSignal(e.target.value)}
          >
            {impact.without.map((item) => (
              <option key={item.id} value={item.id}>
                {names[item.id]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p aria-live="polite">
        <b>
          {scenario.changed} of {impact.scored}
        </b>{" "}
        scored wallets would change risk bands. This simulation leaves the
        approved list unchanged.
      </p>
      <div className="bands">
        {["clean", "review", "flagged"].map((key, i) => (
          <div key={key}>
            <span>{["Clean", "For review", "Flagged"][i]}</span>
            <strong>
              {impact.baseline[key]} → {scenario[key]}
            </strong>
            <div className="meter">
              <b
                style={{ width: (100 * scenario[key]) / impact.scored + "%" }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

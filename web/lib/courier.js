// Talks to the Courier relayer (agents/src/courier.js).
import { COURIER_URL } from "./aevum";

async function call(path, init) {
  const res = await fetch(`${COURIER_URL}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(body.error ?? `Courier error ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return body;
}

export const quote = (address) => call(`/quote/${address}`);

export const relay = (payload) =>
  call("/relay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });

/** JSON turns bigints into strings; viem wants bigints back for uint256 fields. */
export function reviveTypedData(td) {
  const m = td.message;
  return {
    ...td,
    message: { ...m, round: BigInt(m.round), amount: BigInt(m.amount), deadline: BigInt(m.deadline) },
  };
}

// "Courier paused" state: keep the signature so it can be sent when the Courier is back.
const KEY = "dropcity:pending-claim";
export const savePending = (p) => localStorage.setItem(KEY, JSON.stringify(p));
export const loadPending = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};
export const clearPending = () => localStorage.removeItem(KEY);

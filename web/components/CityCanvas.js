"use client";
// The city: the Neon Metropolis art from Figma (public/city-art.svg, node 29:72157), driven by real vault data.
// Each short window line on a tower is one wallet:
//   lit yellow ▮ = claimed this round · orange + ✕ pin = flagged by Scout · ★ shield = citizen · dim = waiting.
// A Courier pod drives Factory → Mayor hall → tower for every new relayed claim.
import { useEffect, useRef, useState } from "react";

const NS = "http://www.w3.org/2000/svg";
const C = { route: "#71e0e8", pod: "#83eaf0", window: "#f0e442", citizen: "#e69f00", sybil: "#d55e00", success: "#009e73", review: "#9db1c4" };
const FACTORY = [190, 332];
const HALL = [476, 306];
const D1 = [478, 179];
const D2 = [397, -161]; // the two street directions in the art

const el = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
const isPink = (hex) => {
  if (!hex?.startsWith("#") || hex.length < 7) return false;
  const n = parseInt(hex.slice(1, 7), 16);
  const r = n >> 16, g = (n >> 8) & 255;
  return r > 150 && r > g + 40;
};
function leg(A, B) {
  const det = D1[0] * D2[1] - D1[1] * D2[0], dx = B[0] - A[0], dy = B[1] - A[1], a = (dx * D2[1] - dy * D2[0]) / det;
  return [[A[0] + a * D1[0], A[1] + a * D1[1]], B];
}
const plen = (pts) => pts.slice(1).reduce((s, p, k) => s + Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]), 0);
function at(pts, d) {
  for (let k = 1; k < pts.length; k++) {
    const l = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (d <= l) { const u = d / l; return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * u, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * u]; }
    d -= l;
  }
  return pts[pts.length - 1];
}

/** Read the Figma art once: towers and their short window lines (one slot per wallet). */
function parseArt(svg) {
  const towers = [...svg.querySelectorAll('g[id^="tower-"]')].map((g, ti) => {
    const wins = [];
    g.querySelectorAll("path").forEach((p) => {
      const st = p.getAttribute("stroke"), d = p.getAttribute("d");
      if (p.getAttribute("fill") || !st || isPink(st)) return;
      const subs = d.match(/M[^M]+/g) || [], keep = [];
      subs.forEach((sp) => {
        const n = sp.match(/-?[\d.]+/g).map(Number);
        if (n.length === 4 && Math.hypot(n[2] - n[0], n[3] - n[1]) < 34) wins.push({ d: sp, stroke: st, w: p.getAttribute("stroke-width") || "1" });
        else keep.push(sp);
      });
      if (keep.length === subs.length) return;
      if (keep.length) p.setAttribute("d", keep.join("")); else p.remove();
    });
    wins.forEach((w) => { w.el = el("path", { d: w.d, stroke: w.stroke, "stroke-width": w.w, class: "win" }, g); w.t = ti; });
    g.dataset.tower = ti;
    g.setAttribute("tabindex", "0");
    g.setAttribute("role", "button");
    const name = g.id.replace(/^tower-\d+-/, "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    g.setAttribute("aria-label", `${name} tower`);
    const bb = g.getBBox();
    return { g, name, wins, top: [bb.x + bb.width / 2, bb.y], base: [bb.x + bb.width / 2, bb.y + bb.height] };
  });
  return { towers, slots: towers.flatMap((t) => t.wins) };
}

/**
 * Which tower each wallet lives in. Flagged wallets fill the last windows together, so a farm
 * reads as one "bad block" instead of ✕ pins all over town.
 */
export function layoutWallets(wallets, slots) {
  const byTower = new Map();
  const slotOf = new Map();
  const ordered = [...wallets.filter((w) => w.status !== "flagged"), ...wallets.filter((w) => w.status === "flagged")];
  const offset = Math.max(0, slots.length - ordered.length);
  ordered.forEach((w, n) => {
    const i = n < ordered.length - wallets.filter((x) => x.status === "flagged").length ? n : n + offset;
    const s = slots[i % slots.length];
    slotOf.set(w.address, s);
    if (!byTower.has(s.t)) byTower.set(s.t, []);
    byTower.get(s.t).push(w);
  });
  return { byTower, slotOf };
}

export default function CityCanvas({ city, me, selected, onSelect, onLayout }) {
  const host = useRef(null);
  const model = useRef(null);
  const seen = useRef(null);
  const [ready, setReady] = useState(false);

  // Load the art and set up animation once.
  useEffect(() => {
    let stop = false, raf = 0;
    (async () => {
      const text = await (await fetch("/city-art.svg")).text();
      if (stop || !host.current) return;
      host.current.innerHTML = text;
      const svg = host.current.querySelector("svg");
      svg.setAttribute("role", "group");
      svg.setAttribute("aria-label", "Drop City: one tower window per wallet");
      const { towers, slots } = parseArt(svg);
      const fx = el("g", { id: "fx" }, svg);
      const pins = el("g", { id: "pins" }, fx);
      const pods = el("g", { id: "pods" }, fx);
      const rail = svg.querySelector("#Vector_150");
      const train = svg.querySelector("#transit-train");
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const m = { svg, towers, slots, pins, pods, couriers: [], still };
      model.current = m;
      towers.forEach((t, ti) => {
        t.g.addEventListener("click", (e) => { e.stopPropagation(); onSelect?.(ti, t.g); });
        t.g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect?.(ti, t.g); } });
      });
      svg.addEventListener("click", () => onSelect?.(null));

      let L0 = 0, P0, A0, railLen = 0;
      if (rail && train) {
        railLen = rail.getTotalLength();
        let best = 1e9;
        for (let l = 0; l < railLen; l += 2) { const p = rail.getPointAtLength(l); if (Math.abs(p.x - 669) < best) { best = Math.abs(p.x - 669); L0 = l; } }
        P0 = rail.getPointAtLength(L0);
      }
      const angAt = (l) => { const a = rail.getPointAtLength(Math.max(0, l - 2)), b = rail.getPointAtLength(Math.min(railLen, l + 2)); return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI; };
      if (rail && train) A0 = angAt(L0);
      let prev = performance.now();
      const frame = (now) => {
        const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
        if (!still && rail && train) {
          const l = (L0 + (now / 1000) * 45) % railLen, p = rail.getPointAtLength(l);
          train.setAttribute("transform", `translate(${(p.x - P0.x).toFixed(1)},${(p.y - P0.y).toFixed(1)}) rotate(${(angAt(l) - A0).toFixed(1)},${P0.x},${P0.y})`);
        }
        for (const c of m.couriers) {
          c.d += dt * 160;
          const p = at(c.pts, Math.min(c.d, c.len));
          c.pod.setAttribute("transform", `translate(${p[0].toFixed(1)},${p[1].toFixed(1)})`);
          if (c.d >= c.len) { c.pod.remove(); c.done = true; }
        }
        m.couriers = m.couriers.filter((c) => !c.done);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      setReady(true);
    })();
    return () => { stop = true; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Paint wallets onto windows whenever the snapshot changes.
  useEffect(() => {
    const m = model.current;
    if (!ready || !m || !city) return;
    const { byTower, slotOf } = layoutWallets(city.wallets, m.slots);
    onLayout?.(byTower, m.towers.map((t) => t.name));

    const bySlot = new Map();
    for (const w of city.wallets) {
      const s = slotOf.get(w.address);
      if (!bySlot.has(s)) bySlot.set(s, []);
      bySlot.get(s).push(w);
    }
    for (const s of m.slots) {
      const ws = bySlot.get(s) ?? [];
      let stroke = s.stroke, filter = null, dash = null, state = "empty";
      if (ws.some((w) => w.status === "flagged")) { stroke = C.sybil; state = "flagged"; }
      else if (ws.some((w) => w.status === "claimed")) { stroke = C.window; filter = "url(#glow)"; state = "claimed"; }
      else if (ws.some((w) => w.status === "review")) { stroke = C.review; dash = "2 2"; state = "review"; }
      else if (ws.length) state = "waiting";
      s.el.setAttribute("stroke", stroke);
      s.el.dataset.state = state;
      filter ? s.el.setAttribute("filter", filter) : s.el.removeAttribute("filter");
      dash ? s.el.setAttribute("stroke-dasharray", dash) : s.el.removeAttribute("stroke-dasharray");
    }

    // Pins: ✕ on towers with flagged wallets, ★ on towers with citizens, ⌂ on your own window.
    m.pins.innerHTML = "";
    m.towers.forEach((tw, ti) => {
      const ws = byTower.get(ti) ?? [];
      if (ws.some((w) => w.status === "flagged")) {
        const [x, y] = tw.top, p = el("g", { transform: `translate(${x},${y - 12})`, "data-pin": "sybil" }, m.pins);
        el("path", { d: "M0 -8L8 0L0 8L-8 0Z", fill: "#101321", stroke: C.sybil, "stroke-width": 1.6 }, p);
        el("path", { d: "M-3 -3L3 3M3 -3L-3 3", stroke: C.sybil, "stroke-width": 1.8, "stroke-linecap": "round" }, p);
      }
      if (ws.some((w) => w.citizen)) {
        const [x, y] = tw.base, p = el("g", { transform: `translate(${x + 16},${y - 6})`, "data-pin": "citizen" }, m.pins);
        el("path", { d: "M-5 -10L0 -13L5 -10V-3L0 3L-5 -3Z", fill: "#E5BC77", stroke: "#F5D8A0", "stroke-linejoin": "round" }, p);
        el("path", { d: "M0 -10.4l1.1 2.3 2.4.3-1.8 1.6.5 2.4L0 -5l-2.2 1.2.5-2.4-1.8-1.6 2.4-.3z", fill: "#806748" }, p);
      }
    });
    const mine = me && slotOf.get(me.toLowerCase());
    if (mine) {
      const n = mine.d.match(/-?[\d.]+/g).map(Number);
      const x = (n[0] + n[2]) / 2, y = (n[1] + n[3]) / 2;
      const p = el("g", { transform: `translate(${x},${y})`, "data-pin": "you" }, m.pins);
      el("circle", { r: 9, fill: "none", stroke: C.window, "stroke-width": 1.6 }, p);
      el("path", { d: "M-5 -20h10v6l-5 4-5-4z", fill: "#101321", stroke: C.window }, p);
      el("text", { y: -12.5, "text-anchor": "middle", "font-size": 7, fill: C.window, "font-family": "Inter, sans-serif" }, p).textContent = "⌂";
    }

    // Courier pods for deliveries we have not seen yet (none on first load).
    const txs = city.feed.filter((e) => e.kind === "courier-delivery").map((e) => e);
    if (seen.current) {
      for (const e of txs) {
        if (seen.current.has(e.tx)) continue;
        const s = slotOf.get(e.account);
        if (!s) continue;
        const tw = m.towers[s.t], end = [tw.base[0], tw.base[1] + 6];
        const pts = [FACTORY, ...leg(FACTORY, HALL), ...leg(HALL, end)];
        const pod = el("g", { "data-pod": e.tx }, m.pods);
        el("circle", { r: 7, fill: C.pod, opacity: 0.25 }, pod);
        el("rect", { x: -5, y: -3.5, width: 10, height: 7, rx: 2, fill: C.pod, stroke: "#0b1020" }, pod);
        m.couriers.push({ pod, pts, len: plen(pts), d: m.still ? plen(pts) : 0 });
      }
    }
    seen.current = new Set(txs.map((e) => e.tx));
  }, [city, ready, me, onLayout]);

  // Selection is immediate and independent of repainting the wallet and Courier layers.
  useEffect(() => {
    if (!ready || !model.current) return;
    model.current.towers.forEach(({ g }, index) => {
      g.classList.toggle("sel", index === selected);
      g.setAttribute("aria-pressed", String(index === selected));
    });
  }, [ready, selected]);

  return <div className="city-art" ref={host} data-ready={ready} />;
}

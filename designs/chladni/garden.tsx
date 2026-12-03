"use client";
// Sand Rake: Chladni's Contact frame. The plate's sand, raked: a bronze tray of pale sand combed in straight lines, the
// four contact buttons set in it as stones with rings combed round them, and the pointer towing a five-tine rake whose
// grooves stay where the visitor has been. Pressing a stone re-combs its rings; "Rake smooth" lays the garden fresh.
//
// The prototype drew this on a persistent Canvas 2D. Here it is SVG, so the look adds no canvas: the resting garden is
// one pattern-filled rect plus a few ellipses, and each stretch of raking is a small group of paths (a wide sand-coloured
// stroke that smooths the band, then the grooves stroked three times against a fixed light: shadowed wall, lit wall,
// bed). Paths only change on a pointer move; there is no frame loop while raking, and only the newest group is touched.
// The one rAF use is the 1.5s hint stroke the first time the garden scrolls into view.
import { useEffect, useRef, type ReactNode } from "react";
import { RINGS, TINES, centreD, gapFor, head, hintPoint, inIsle, pull, tinesD, towFor, type Head, type Isle, type Vertex } from "./rake";
import "./garden.css";

const NS = "http://www.w3.org/2000/svg";
const STRETCH = 32; // vertices per group of paths: a group's box is what the browser repaints on a move, so keep it small
const KEEP = 160; // groups kept (about 20,000px of raking); beyond that the oldest grooves are let go
const RECUT = 4; // vertices of the last stretch whose grooves the next one cuts again (its band wipes them on a bend)
const EMBOSS = [["sh", "translate(-.8 -.8)"], ["lt", "translate(.9 .9)"], ["bed", ""]] as const; // shadowed wall, lit wall, bed
const HINT_MS = 1500, WIPE_MS = 900;

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** An SVG element with attributes. */
function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** An island's outline grown by `e` px (an ellipse or a rounded rect), with the emboss offset in front of its tilt. */
function outline(s: Isle, e: number, cls: string, shift = ""): SVGElement {
  if (s.kind === "stone") return el("ellipse", { class: cls, cx: s.cx.toFixed(1), cy: s.cy.toFixed(1), rx: (s.rx + e).toFixed(1), ry: (s.ry + e).toFixed(1), transform: `${shift} rotate(${s.rot} ${s.cx.toFixed(1)} ${s.cy.toFixed(1)})`.trim() });
  const w = s.w + e * 2, h = s.h + e * 2;
  return el("rect", { class: cls, x: (s.x - e).toFixed(1), y: (s.y - e).toFixed(1), width: w.toFixed(1), height: h.toFixed(1), rx: Math.min(s.r + e, w / 2, h / 2).toFixed(1), ...(shift ? { transform: shift } : {}) });
}

/** Chladni's ContactFrame: the shared Contact copy and buttons, set in the raked garden. */
export default function Garden({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const $ = <T extends Element>(s: string) => root.querySelector<T>(s);
    const pattern = $<SVGPatternElement>("#ch-comb"), base = $<SVGGElement>(".ch-rk-isles"), top = $<SVGSVGElement>(".ch-rk-top");
    const tool = $<HTMLElement>(".ch-rake"), smooth = $<HTMLButtonElement>(".ch-smooth");
    if (!pattern || !base || !top || !tool || !smooth) return;
    const cloud = $<HTMLElement>(".cl"), stones = Array.from(root.querySelectorAll<HTMLElement>(".cl-node"));

    let W = 0, H = 0, gp = 8, tow = 20, bw = 20, wide = true; // wide: the stones sit beside the lettering, not under it
    let isles: Isle[] = [];
    let rk: Head | null = null; // the rake head while it is down
    // the group of paths being extended: `vs` is this stretch, `pre` the tail of the last one whose grooves it re-cuts
    let cur: { vs: Vertex[]; pre: Vertex[]; band: SVGPathElement; cuts: SVGPathElement[] } | null = null;
    let userMoved = false, hinted = false, raf = 0, rz = 0, wipe = 0;
    const recombed = new Map<number, SVGGElement>(); // a stone's latest re-combed rings, replaced on the next press

    /** The rings round one island: a patch of smooth sand, then RINGS embossed outlines. */
    const rings = (s: Isle) => {
      const g = el("g", { class: "ch-rk-isle" });
      g.append(outline(s, gp * (RINGS + 0.3), "ch-rk-wipe"));
      for (let k = 0; k < RINGS; k++) for (const [cls, shift] of EMBOSS) { const o = outline(s, gp * (k + 0.8), `ch-rk-${cls}`, shift); o.style.setProperty("--k", String(k)); g.append(o); }
      return g;
    };

    /** Measures the garden: groove spacing, the rake's size, and the islands (the text block, then the four stones). */
    const measure = () => {
      const fr = root.getBoundingClientRect();
      W = root.clientWidth; H = root.clientHeight;
      gp = gapFor(W); tow = towFor(gp); bw = gp * TINES * 0.5;
      wide = !!cloud && cloud.offsetLeft > W * 0.3; // in one column the stones' box starts at the left padding
      // the straight combing: one groove per `gp`, drawn by the pattern's three lines
      pattern.setAttribute("height", gp.toFixed(2));
      pattern.querySelectorAll("line").forEach((l) => { l.setAttribute("y1", (gp * 0.6).toFixed(2)); l.setAttribute("y2", (gp * 0.6).toFixed(2)); });
      const copy = Array.from(root.querySelectorAll<HTMLElement>(".ly-contact-k, .ly-contact-h, .ly-contact-s")).map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0);
      isles = [];
      if (copy.length) {
        const l = Math.min(...copy.map((r) => r.left)), t = Math.min(...copy.map((r) => r.top)), r = Math.max(...copy.map((c) => c.right)), b = Math.max(...copy.map((c) => c.bottom));
        const pad = gp * 2.6; // wider than half the rake, so a tine skimming the block never runs under the lettering
        isles.push({ kind: "box", x: l - fr.left - pad, y: t - fr.top - pad, w: r - l + pad * 2, h: b - t + pad * 2, r: 14 });
      }
      for (const n of stones) {
        // the centre from the box (a tilt or a hover scale keeps it), the size from the layout (they do not)
        const r = n.getBoundingClientRect();
        isles.push({ kind: "stone", cx: r.left + r.width / 2 - fr.left, cy: r.top + r.height / 2 - fr.top, rx: n.offsetWidth / 2 + 1, ry: n.offsetHeight / 2 + 1, rot: parseFloat(getComputedStyle(n).rotate) || 0 });
      }
      tool.style.width = `${(bw * 2).toFixed(1)}px`; tool.style.height = `${(tow + 3).toFixed(1)}px`; tool.style.transformOrigin = `${bw.toFixed(1)}px ${tow.toFixed(1)}px`;
    };

    /** Lifts the rake off the sand: the tool hides and the next move starts a new stroke. */
    const lift = () => { rk = null; cur = null; delete root.dataset.raking; };

    /** Lays the resting garden: every stroke gone, rings round every island. */
    const lay = () => {
      lift();
      top.replaceChildren(); recombed.clear();
      base.replaceChildren(...isles.map(rings));
    };

    /** Cuts new vertices of the head's path into the sand, extending the newest group or starting the next. */
    const cut = (vs: Vertex[]) => {
      for (const v of vs) {
        if (!cur || cur.vs.length >= STRETCH) {
          const prev = cur;
          const g = el("g", { class: "ch-rk-c" }), band = el("path", { class: "ch-rk-band", "stroke-width": ((bw + gp * 0.15) * 2).toFixed(1) });
          const cuts = EMBOSS.map(([cls, shift]) => el("path", { class: `ch-rk-${cls}`, ...(shift ? { transform: shift } : {}) }));
          g.append(band, ...cuts); top.append(g);
          // continuing a stroke: start from the last stretch's final vertex so the band and grooves join without a gap
          const joined = prev && !v.brk;
          cur = { vs: joined ? [prev.vs[prev.vs.length - 1]] : [], pre: joined ? prev.vs.slice(-(RECUT + 1), -1) : [], band, cuts };
          while (top.childElementCount > KEEP) top.firstElementChild?.remove();
        }
        cur.vs.push(v);
      }
      if (!cur || !vs.length) return;
      const d = tinesD([...cur.pre, ...cur.vs], gp);
      cur.band.setAttribute("d", centreD(cur.vs));
      for (const p of cur.cuts) p.setAttribute("d", d);
    };

    /** Shows the rake at its head, handle pointing at the pointer. */
    const place = () => {
      if (!rk) return;
      tool.style.transform = `translate3d(${(rk.x - bw).toFixed(1)}px, ${(rk.y - tow).toFixed(1)}px, 0) rotate(${Math.atan2(rk.hx, -rk.hy).toFixed(3)}rad)`;
      root.dataset.raking = "";
    };

    /** Tows the rake toward (x, y), cutting whatever stretch that drags it through. */
    const rake = (x: number, y: number) => {
      if (!rk) rk = head(x, y);
      else cut(pull(rk, x, y, tow));
      place();
    };

    /** The whole hint stroke in one go: the designed still, and how a resize puts the hint back. */
    const hintStill = () => {
      lift();
      const p0 = hintPoint(0, W, H, wide);
      rk = head(p0.x - tow, p0.y);
      for (let i = 0; i <= 40; i++) { const p = hintPoint(i / 40, W, H, wide); cut(pull(rk, p.x, p.y, tow)); }
      lift();
    };

    /** One slow unprompted stroke through open sand, the first time the garden is seen: the rake shows what it does. */
    const hint = () => {
      if (hinted || userMoved) return;
      hinted = true;
      if (calm()) return hintStill();
      const p0 = hintPoint(0, W, H, wide);
      let t0 = 0;
      lift(); rk = head(p0.x - tow, p0.y);
      const tick = (now: number) => {
        raf = 0;
        if (userMoved) return; // the visitor took the rake
        t0 ||= now + 500; // a beat after the garden arrives
        const u = Math.max(0, Math.min(1, (now - t0) / HINT_MS)), p = hintPoint(u * u * (3 - 2 * u), W, H, wide);
        if (u > 0) rake(p.x, p.y);
        if (u < 1) raf = requestAnimationFrame(tick);
        else lift();
      };
      raf = requestAnimationFrame(tick);
    };

    /** A pointer in the garden: the first one takes the rake from the hint, then every move tows it (or lifts it). */
    const onMove = (ev: Event) => {
      const e = ev as PointerEvent, fr = root.getBoundingClientRect(), x = e.clientX - fr.left, y = e.clientY - fr.top;
      if (!userMoved) { userMoved = true; cancelAnimationFrame(raf); raf = 0; lift(); }
      if (wipe) return; // the garden is being laid fresh
      // over a stone, the lettering or the smooth button the rake is lifted: they are for pressing and reading
      const t = e.target as Element | null;
      if (t?.closest?.("a, button") || isles.some((s) => inIsle(s, x, y))) return lift();
      rake(x, y);
    };
    /** A finger lifted is the rake lifted; a mouse keeps raking with no button down. */
    const onUp = (ev: Event) => { if ((ev as PointerEvent).pointerType === "touch") lift(); };

    /** Combs fresh rings round stone `i`, over whatever the rake did there. */
    const recomb = (i: number) => {
      const s = isles[isles.length - stones.length + i]; // the stones are the last islands, in button order
      if (!s) return;
      recombed.get(i)?.remove();
      const g = rings(s);
      g.classList.add("ch-rk-fresh"); // garden.css brings the rings in one after another, nearest first
      top.append(g); recombed.set(i, g);
      cur = null; // later raking goes over the fresh rings, not under them
    };

    /** "Rake smooth": the strokes are wiped away left to right, then the resting garden is laid again. */
    const relay = () => {
      lift();
      clearTimeout(wipe);
      if (calm()) { wipe = 0; return lay(); }
      top.classList.add("ch-rk-out");
      wipe = window.setTimeout(() => { wipe = 0; lay(); top.classList.remove("ch-rk-out"); }, WIPE_MS);
    };

    /** Measures and lays the garden again; the hint stroke, once shown, goes back in finished (unless they have raked). */
    const rebuild = () => { cancelAnimationFrame(raf); raf = 0; measure(); lay(); if (hinted && !userMoved) hintStill(); };
    measure(); lay();
    const presses = stones.map((_, i) => () => recomb(i));
    stones.forEach((n, i) => n.addEventListener("click", presses[i]));
    smooth.addEventListener("click", relay);
    for (const t of ["pointermove", "pointerdown"]) root.addEventListener(t, onMove);
    root.addEventListener("pointerup", onUp);
    root.addEventListener("pointerleave", lift);
    root.addEventListener("pointercancel", lift);
    const io = new IntersectionObserver(([en]) => { if (en?.isIntersecting) { io.disconnect(); hint(); } }, { threshold: 0.35 });
    io.observe(root);
    // a resize moves the islands, so the garden is laid again (the strokes would no longer line up with them)
    const ro = new ResizeObserver(() => {
      if (root.clientWidth === W && root.clientHeight === H) return;
      cancelAnimationFrame(rz);
      rz = requestAnimationFrame(rebuild);
    });
    ro.observe(root);
    let alive = true;
    document.fonts?.ready.then(() => { if (alive && !userMoved) rebuild(); }); // the text block's box settles with its font

    return () => {
      alive = false;
      cancelAnimationFrame(raf); cancelAnimationFrame(rz); clearTimeout(wipe);
      io.disconnect(); ro.disconnect();
      stones.forEach((n, i) => n.removeEventListener("click", presses[i]));
      smooth.removeEventListener("click", relay);
      for (const t of ["pointermove", "pointerdown"]) root.removeEventListener(t, onMove);
      root.removeEventListener("pointerup", onUp);
      root.removeEventListener("pointerleave", lift);
      root.removeEventListener("pointercancel", lift);
      top.replaceChildren(); base.replaceChildren(); top.classList.remove("ch-rk-out");
      delete root.dataset.raking;
    };
  }, []);

  return (
    <div className="ch-tray">
      <div className="ch-garden" ref={ref}>
        <svg className="ch-rk" aria-hidden="true" focusable="false">
          <defs>
            <pattern id="ch-comb" patternUnits="userSpaceOnUse" width="16" height="8">
              {EMBOSS.map(([cls, shift]) => <line key={cls} className={`ch-rk-${cls}`} x1="-2" x2="18" y1="4.8" y2="4.8" transform={shift || undefined} />)}
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#ch-comb)" />
          <g className="ch-rk-isles" />
        </svg>
        <svg className="ch-rk ch-rk-top" aria-hidden="true" focusable="false" />
        <i className="ch-grain" aria-hidden="true" />
        {children}
        <button type="button" className="ch-smooth">Rake smooth</button>
        <span className="ch-rake" aria-hidden="true"><i /><b /></span>
      </div>
    </div>
  );
}

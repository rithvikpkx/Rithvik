"use client";
// Night Dunes' Contact frame: the tent at the end of the walk. The shared Contact copy and cloud are inside, in the
// only warm light of the look; the flap is zipped over them. Drag the pull down (or click the canvas, press the
// button, or tab into the tent) and the two sides part along a curve, every tooth keeping its place on its tape
// (zipper.ts). The flap is a clip-path on real DOM; tape, stitching, teeth and slider are a handful of SVG paths
// rewritten only while the pull moves. Calm visitors and no-JS get the tent open.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { PULL, SLIDER, edgePath, flapClip, seamTail, settle, swing, toothOffset, zipEdges, zipLayout, type Zip } from "./zipper";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const SIDES = [-1, 1] as const;

type Api = { toggle: () => void; nudge: (by: number) => void };

/** The zipped tent flap around the shared Contact body (the skin's `ContactFrame`). */
export default function TentFrame({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const id = useId();

  useEffect(() => {
    const el = root.current;
    const flap = el?.querySelector<HTMLElement>(".nd-flap"), grip = el?.querySelector<HTMLElement>(".nd-zip-grip"), inner = el?.querySelector<HTMLElement>(".nd-tent-in");
    const slider = el?.querySelector<SVGGElement>(".nd-zip-slider"), pull = el?.querySelector<SVGGElement>(".nd-zip-pull"), btn = el?.querySelector<HTMLButtonElement>(".nd-zip-btn");
    if (!el || !flap || !grip || !inner || !slider || !pull || !btn) return;
    const tapes = Array.from(el.querySelectorAll<SVGPathElement>(".nd-zip-tape")), stitches = Array.from(el.querySelectorAll<SVGPathElement>(".nd-zip-stitch"));
    const teeth = Array.from(el.querySelectorAll<SVGPathElement>(".nd-zip-teeth"));

    let z: Zip = zipLayout(1, 1), th = 4, per = 7; // th: a tooth's thickness; per: the pitch as the dash pattern really repeats (both rounded once)
    let p = calm() ? 1 : 0, pT: number | null = null, rate = 6; // p: the pull, 0 shut .. 1 open; pT: where it is running to
    let ang = 0, angV = 0, angT = 0, vel = 0;
    let drag: { y: number; p0: number; t: number; near: boolean; moved: number } | null = null;
    let raf = 0, last = 0, hint = 0, guard = 0, touched = false, skipClick = false, shown = true;

    /** Clips the flap to everything outside the opening and rewrites the zipper for the current pull. */
    const apply = () => {
      const e = zipEdges(z, p), k = z.tp / 7, tw = z.tp * 1.25, tapeW = 8.5 * k;
      flap.style.clipPath = flapClip(z, e);
      SIDES.forEach((side, i) => {
        tapes[i]?.setAttribute("d", edgePath(z, e, side, tapeW / 2).d + seamTail(z, e, side, tapeW / 2));
        stitches[i]?.setAttribute("d", edgePath(z, e, side, tapeW + 3.2 * k).d + seamTail(z, e, side, tapeW + 3.2 * k));
        // teeth are dashes of a thick stroke: along the open edge (reaching into the opening), then down the shut seam
        const edge = edgePath(z, e, side, -tw * 0.25), free = teeth[i * 2], shut = teeth[i * 2 + 1];
        if (free) { free.setAttribute("d", edge.d); free.style.strokeDashoffset = toothOffset(e.ys - edge.len, th, per, side).toFixed(2); }
        const sx = (z.cx + side * tw * 0.17).toFixed(1);
        if (shut) { shut.setAttribute("d", `M${sx} ${e.ys.toFixed(1)}L${sx} ${(z.H + 12).toFixed(1)}`); shut.style.strokeDashoffset = toothOffset(e.ys, th, per, side).toFixed(2); }
      });
      slider.setAttribute("transform", `translate(${z.cx.toFixed(1)} ${e.ys.toFixed(1)}) scale(${k.toFixed(3)})`);
      pull.setAttribute("transform", `translate(0 5.3) rotate(${((-ang * 180) / Math.PI).toFixed(1)})`);
      grip.style.transform = `translate(${z.cx.toFixed(1)}px, ${e.ys.toFixed(1)}px)`;
      el.style.setProperty("--nd-zip", p.toFixed(3));
      el.toggleAttribute("data-open", p > 0.98);
      if (p > 0.5 !== shown) { // the button says what it will do next (written here, not through state: the pull moves every frame)
        shown = p > 0.5;
        btn.textContent = shown ? "Zip up" : "Unzip the tent";
        btn.setAttribute("aria-expanded", String(shown));
      }
    };

    /** Measures the tent and sizes the zipper to it (tooth pitch, dash pattern), then redraws. */
    const layout = () => {
      if (el.clientWidth < 2 || el.clientHeight < 2) return;
      z = zipLayout(el.clientWidth, el.clientHeight);
      const round = (v: number) => Math.round(v * 100) / 100, gap = round(z.tp * 0.44);
      th = round(z.tp * 0.56); per = th + gap;
      teeth.forEach((t) => { t.style.strokeWidth = `${(z.tp * 1.25).toFixed(2)}px`; t.style.strokeDasharray = `${th} ${gap}`; });
      tapes.forEach((t) => { t.style.strokeWidth = `${((8.5 * z.tp) / 7).toFixed(2)}px`; });
      apply();
    };

    /** One frame: the pull runs toward its target, the tab swings on its spring; sleeps once both have settled. */
    const tick = (now: number) => {
      raf = 0;
      if (document.hidden) { last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      let busy = !!drag;
      if (pT !== null && !drag) {
        p += (pT - p) * (1 - Math.exp(-dt * rate));
        if (Math.abs(pT - p) < 0.002) { p = pT; pT = null; } else busy = true;
      }
      [ang, angV] = swing(ang, angV, angT, dt); // under-damped: the tab wobbles when let go
      if (Math.abs(angT - ang) > 0.002 || Math.abs(angV) > 0.01) busy = true; else { ang = angT; angV = 0; }
      apply();
      if (busy) raf = requestAnimationFrame(tick); else last = 0;
    };
    /** Starts the loop; a calm visitor lands on the target at once. */
    const kick = () => {
      if (calm()) { if (pT !== null) { p = pT; pT = null; } ang = angT = angV = 0; apply(); return; }
      if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
    };
    /** Sends the pull to `to` at ease rate `r` (the button, the keys, a click, tabbing in). */
    const run = (to: number, r: number) => { touched = true; clearTimeout(hint); rate = r; pT = clamp(to, 0, 1); kick(); };
    api.current = {
      toggle: () => run((pT ?? p) > 0.5 ? 0 : 1, 3.4),
      nudge: (by) => run(Math.round((pT ?? p) * 4) / 4 + by, 5),
    };

    /** A pointer event's place inside the tent, in px. */
    const at = (e: PointerEvent): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    /** A press on the canvas (mouse) or on the pull (any pointer) takes hold of the zipper. */
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null, onGrip = !!t?.closest(".nd-zip-grip");
      if (e.button !== 0 || calm() || !(onGrip || t?.closest(".nd-flap"))) return; // the revealed content keeps its own presses
      if (e.pointerType === "touch" && !onGrip) return; // a finger on the canvas scrolls the page; its tap is the click below
      const [x, y] = at(e), ys = z.y0 + p * (z.y1 - z.y0);
      touched = true; clearTimeout(hint); pT = null; vel = 0;
      drag = { y, p0: p, t: performance.now(), near: onGrip || Math.hypot(x - z.cx, y - (ys + z.tp * 3)) < 56, moved: 0 };
      el.setAttribute("data-held", "");
      try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    };
    /** While held, the pull follows the hand and remembers how fast it was going. */
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const [x, y] = at(e), now = performance.now(), np = clamp(drag.p0 + (y - drag.y) / Math.max(1, z.y1 - z.y0), 0, 1);
      vel = vel * 0.5 + (((np - p) / Math.max(8, now - drag.t)) * 1000) * 0.5;
      drag.t = now; drag.moved = Math.max(drag.moved, Math.abs(y - drag.y)); p = np;
      const ys = z.y0 + p * (z.y1 - z.y0);
      angT = drag.near ? clamp(Math.atan2(x - z.cx, Math.max(12, y - (ys + z.tp * 0.8))), -1, 1) : 0; // the tab points at the hand that holds it
      kick();
    };
    /** Let go: a press that never moved is a click; otherwise the pull runs on, runs back or stays (zipper.ts settle). */
    const onUp = () => {
      if (!drag) return;
      const d = drag;
      drag = null; angT = 0; el.removeAttribute("data-held");
      skipClick = true; clearTimeout(guard); guard = window.setTimeout(() => { skipClick = false; }, 250); // the click that follows this release is already handled
      if (d.moved < 5) { if (p < 0.5 || d.near) api.current?.toggle(); else kick(); return; } // a plain click: the canvas opens, the pull works both ways
      const to = settle(p, d.p0, performance.now() - d.t > 90 ? 0 : vel); // held still before letting go: no fling
      rate = 6;
      if (to !== null) pT = to;
      kick();
    };
    /** A tap on the canvas or the pull that was not already handled as a press (touch on the canvas, mostly). */
    const onClick = (e: MouseEvent) => {
      if (skipClick) { skipClick = false; return; }
      const t = e.target as Element | null;
      if (t?.closest(".nd-zip-grip") || (p < 0.5 && t?.closest(".nd-flap"))) api.current?.toggle(); // a tap on the canvas (touch never starts a drag there)
    };
    /** Tabbing into the tent opens it: nothing inside is ever out of reach. */
    const onFocus = () => { if ((pT ?? p) < 0.98) run(1, 5); };
    /** Back from a hidden tab: carry on if the pull was mid-run. */
    const onVis = () => { if (!document.hidden && (pT !== null || drag)) kick(); };
    /** Performance mode switched on: the tent is open, at once. */
    const onMode = () => { if (calm() && p < 1) { cancelAnimationFrame(raf); raf = 0; pT = null; p = 1; ang = angT = angV = 0; apply(); } };

    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(el);
    // a first pull the first time the tent is on screen, to show what the seam does
    const io = new IntersectionObserver(([en]) => {
      if (!en?.isIntersecting || touched || calm()) return;
      io.disconnect();
      hint = window.setTimeout(() => { if (!touched && !calm()) { rate = 2.6; pT = 0.3; kick(); } }, 700);
    }, { threshold: 0.5 });
    io.observe(el);
    const mo = new MutationObserver(onMode);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClick);
    inner.addEventListener("focusin", onFocus);
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelAnimationFrame(raf); clearTimeout(hint); clearTimeout(guard);
      ro.disconnect(); io.disconnect(); mo.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClick);
      inner.removeEventListener("focusin", onFocus);
      document.removeEventListener("visibilitychange", onVis);
      api.current = null;
    };
  }, []);

  /** Arrow keys on the button work the zipper a quarter at a time (Enter and Space toggle it, as a button does). */
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const by = e.key === "ArrowDown" ? 0.25 : e.key === "ArrowUp" ? -0.25 : 0;
    if (!by) return;
    e.preventDefault();
    api.current?.nudge(by);
  };

  return (
    <div className="nd-tent" ref={root}>
      <div className="nd-tent-in" id={id}>{children}</div>
      {/* the flap casts its shadow on the inside through the wrapper: a drop-shadow follows the child's clip-path */}
      <div className="nd-flap-cast" aria-hidden="true">
        <div className="nd-flap"><span className="nd-flap-note">Pull the zipper</span></div>
      </div>
      <svg className="nd-zip" aria-hidden="true" focusable="false">
        <path className="nd-zip-tape" /><path className="nd-zip-tape" />
        <path className="nd-zip-stitch" /><path className="nd-zip-stitch" />
        <path className="nd-zip-teeth" /><path className="nd-zip-teeth" /><path className="nd-zip-teeth" /><path className="nd-zip-teeth" />
        <g className="nd-zip-slider">
          <path className="nd-zip-body" d={SLIDER} />
          <rect className="nd-zip-bridge" x="-2.9" y="-10.3" width="5.8" height="13.3" rx="1.4" />
          <g className="nd-zip-pull">
            <circle className="nd-zip-ring" cx="0" cy="1.4" r="3.9" />
            <path className="nd-zip-tab" d={PULL} />
            <ellipse className="nd-zip-hole" cx="0" cy="27.4" rx="2.5" ry="5.1" />
          </g>
        </g>
      </svg>
      <span className="nd-zip-grip" aria-hidden="true" />
      {/* rendered open (the server render and no-JS never lock Contact away); the effect keeps its label and state current */}
      <button type="button" className="nd-zip-btn" aria-expanded="true" aria-controls={id} onClick={() => api.current?.toggle()} onKeyDown={onKey}>Zip up</button>
    </div>
  );
}

"use client";
import { useEffect, useRef } from "react";
import { BALLS, CAP_ROWS, ROWS, curve, drop, hop, layout, moments, prng, prob, seat, slot, type Board } from "@/lib/play/galton";
import { Icon as Ic } from "../Glyph";
import "./galton.css";

/** A ball in flight: hopping peg to peg (row r, index j), then falling into its slot (fall = true). */
type Ball = { x: number; y: number; x0: number; y0: number; x1: number; y1: number; t: number; dur: number; r: number; j: number; fall: boolean; vy: number; sx: number; sy: number };
/** A ball tumbling out of the opened floor (t < 0 waits its turn). */
type Drop = { x: number; y: number; vx: number; vy: number; t: number };

/** The look's colours as canvas-ready strings (each token resolved through a probe element). */
function palette(el: HTMLElement) {
  const probe = document.createElement("i");
  probe.style.display = "none";
  el.append(probe);
  const read = (v: string) => { probe.style.color = v; return getComputedStyle(probe).color; };
  const pal = { ball: read("var(--accent)"), ink: read("var(--fg)"), muted: read("var(--muted)"), back: read("var(--bg-soft)"), line: read("var(--line)"), bg: read("var(--bg)") };
  probe.remove();
  return pal;
}

/** The Galton Board toy: balls pour from a hopper through ten rows of pegs into eleven bins and heap up into the bell
 *  curve drawn over them. Lean the board (pointer over it, or the Lean slider) and every bounce favours that side, so
 *  the heap and the predicted curve both skew; press the board or Drop again to open the floor and pour again.
 *  One Canvas 2D: fixed parts and settled balls are baked into layers, only balls in flight draw per frame, and the
 *  loop sleeps when the run is over, the board is level, or the toy is off screen. */
export default function Galton() {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const stats = useRef<HTMLPreElement>(null);
  const live = useRef<HTMLParagraphElement>(null);
  const api = useRef<{ lean: (v: number) => void; rerun: () => void } | null>(null);

  useEffect(() => {
    const host = wrap.current!, c = cv.current!, g = c.getContext("2d")!;
    const calm = () => document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bgL = document.createElement("canvas"), binL = document.createElement("canvas"), sprite = document.createElement("canvas");
    const binG = binL.getContext("2d")!;
    let B: Board = layout(600, 500), D = 1, pal = palette(host);
    let state: "pour" | "done" | "drain" = "pour", spawned = 0, acc = 0, lean = 0, leanT = 0, slider = 0, drainT = 0;
    let counts = new Array(ROWS + 1).fill(0) as number[], flying: Ball[] = [], falling: Drop[] = [], pile: [number, number][] = [];
    let raf = 0, last = 0, seen = true, lastStats = "";
    const rand = Math.random, tau = 0.19;
    let grav = 1;

    /** Paints the fixed parts once per size or look: case, funnel, pegs, bin dividers and numbers, and the ball sprite. */
    const paintStatic = () => {
      bgL.width = binL.width = c.width; bgL.height = binL.height = c.height;
      const b = bgL.getContext("2d")!, { d, bx, by, bw, bh, cx } = B;
      b.fillStyle = pal.back; b.strokeStyle = pal.line; b.lineWidth = Math.max(1, d * 0.16);
      b.beginPath(); b.roundRect(bx + 0.5, by + 0.5, bw - 1, bh - 1, d * 0.9); b.fill(); b.stroke();
      b.strokeStyle = pal.ink; b.globalAlpha = 0.55; b.lineWidth = Math.max(1, d * 0.14); b.lineCap = "round"; b.beginPath(); // the funnel
      b.moveTo(cx - bw * 0.4, by + d * 1.6); b.lineTo(cx - d * 0.85, B.neckY);
      b.moveTo(cx + bw * 0.4, by + d * 1.6); b.lineTo(cx + d * 0.85, B.neckY);
      b.stroke(); b.globalAlpha = 1;
      for (let r = 0; r < ROWS; r++) for (let j = 0; j <= r; j++) { // pegs, each with a small highlight
        const x = cx + (j - r / 2) * B.dx, y = B.yP + r * B.dy;
        b.fillStyle = pal.ink; b.beginPath(); b.arc(x, y, B.pegR, 0, 6.2832); b.fill();
        b.fillStyle = pal.bg; b.globalAlpha = 0.55; b.beginPath(); b.arc(x - B.pegR * 0.3, y - B.pegR * 0.3, B.pegR * 0.38, 0, 6.2832); b.fill(); b.globalAlpha = 1;
      }
      b.strokeStyle = pal.ink; b.globalAlpha = 0.3; b.lineWidth = Math.max(1, d * 0.1); b.lineCap = "butt"; b.beginPath(); // bin dividers
      for (let i = 0; i <= ROWS + 1; i++) { const x = Math.round(cx + (i - (ROWS + 1) / 2) * B.dx) + 0.5; b.moveTo(x, B.yBin); b.lineTo(x, B.floorY); }
      b.stroke(); b.globalAlpha = 1;
      if (d >= 9 * D) { // bin numbers, when there is room to read them
        b.fillStyle = pal.muted; b.font = `500 ${Math.round(d * 0.95)}px ui-monospace, Menlo, monospace`; b.textAlign = "center"; b.textBaseline = "top";
        for (let i = 0; i <= ROWS; i++) b.fillText(String(i), cx + (i - ROWS / 2) * B.dx, B.floorY + d * 0.35);
      }
      const s = Math.ceil(d) + 2, rr = d / 2, sg = sprite.getContext("2d")!;
      sprite.width = sprite.height = s;
      sg.fillStyle = pal.ball; sg.beginPath(); sg.arc(s / 2, s / 2, rr * 0.96, 0, 6.2832); sg.fill();
      const hi = sg.createRadialGradient(s / 2 - rr * 0.35, s / 2 - rr * 0.4, 0, s / 2, s / 2, rr); // a lit bead, in the look's accent
      hi.addColorStop(0, "rgba(255,255,255,.75)"); hi.addColorStop(0.45, "rgba(255,255,255,0)"); hi.addColorStop(1, "rgba(0,0,0,.32)");
      sg.fillStyle = hi; sg.beginPath(); sg.arc(s / 2, s / 2, rr * 0.96, 0, 6.2832); sg.fill();
    };
    /** Draws the ball sprite centred on (x, y). */
    const put = (cx: CanvasRenderingContext2D, x: number, y: number) => cx.drawImage(sprite, x - sprite.width / 2, y - sprite.height / 2);

    /** Takes the next free place in a bin; null when the bin is full. */
    const take = (bin: number): [number, number] | null => (counts[bin] >= CAP_ROWS * 3 ? null : slot(B, bin, counts[bin]++));
    /** Starts a ball's next hop toward (x1, y1). */
    const aim = (b: Ball, x1: number, y1: number) => { b.x0 = b.x; b.y0 = b.y; b.x1 = x1; b.y1 = y1; b.t = 0; b.dur = tau * (0.88 + rand() * 0.26); };
    /** Lets one ball out of the hopper. */
    const spawn = () => {
      const b: Ball = { x: B.cx + (rand() - 0.5) * B.d * 0.3, y: B.neckY, x0: 0, y0: 0, x1: 0, y1: 0, t: 0, dur: tau, r: -1, j: 0, fall: false, vy: 0, sx: 0, sy: 0 };
      const s = seat(B, 0, 0); aim(b, s[0], s[1]);
      flying.push(b); spawned++;
    };
    /** Advances one ball; false once it rests in its bin (it is then baked into the bin layer). */
    const advance = (b: Ball, dt: number) => {
      if (b.fall) {
        b.vy += grav * dt; b.y += b.vy * dt; b.x += (b.sx - b.x) * Math.min(1, dt * 14);
        if (b.y >= b.sy) { put(binG, b.sx, b.sy); return false; }
        return true;
      }
      b.t += dt / b.dur;
      if (b.t < 1) { [b.x, b.y] = hop(b.t, b.x0, b.y0, b.x1, b.y1, B.d); return true; }
      b.x = b.x1; b.y = b.y1; b.r++;
      if (b.r === ROWS) {
        const s = take(b.j);
        if (!s) return false; // the bin is full: the ball is simply absorbed
        b.sx = s[0]; b.sy = s[1]; b.fall = true; b.vy = (B.dy / tau) * 0.9;
        return true;
      }
      if (rand() < prob(lean)) b.j++; // the coin flip at this peg
      const s = seat(B, b.r + 1, b.j); aim(b, s[0], s[1]);
      return true;
    };

    /** The frame: the leaning board, the hopper's pile, balls in flight or tumbling out, and the predicted curve. */
    const draw = () => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      const px = B.bx + B.bw / 2, py = B.by + B.bh * 0.55;
      g.translate(px, py); g.rotate(lean * 0.07); g.translate(-px, -py);
      g.drawImage(bgL, 0, 0); g.drawImage(binL, 0, 0);
      const left = state === "pour" ? BALLS - spawned : 0;
      for (let i = 0, n = Math.min(left, pile.length); i < n; i++) put(g, pile[i][0], pile[i][1]);
      for (const b of flying) put(g, b.x, b.y);
      for (const b of falling) put(g, b.x, b.y);
      const { d } = B;
      if (state !== "drain") { // the floor, then the prediction for this lean
        g.strokeStyle = pal.ink; g.globalAlpha = 0.6; g.lineWidth = Math.max(1, d * 0.14);
        g.beginPath(); g.moveTo(B.bx + d * 0.7, B.floorY + 0.5); g.lineTo(B.bx + B.bw - d * 0.7, B.floorY + 0.5); g.stroke();
        g.globalAlpha = 0.9; g.lineWidth = Math.max(1, d * 0.16); g.setLineDash([d * 0.7, d * 0.5]); g.beginPath();
        const p = prob(lean);
        for (let i = 0; i <= 66; i++) {
          const u = -0.5 + (i / 66) * (ROWS + 1), e = curve(u, p, BALLS);
          const x = B.cx + (u - ROWS / 2) * B.dx, y = Math.max(B.yBin - d, B.floorY - (e / 3) * d * 0.99);
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      const p = prob(lean), { mu, sigma } = moments(p), done = state === "drain" ? 0 : spawned - flying.length;
      const s = `n = ${ROWS}    p = ${p.toFixed(2)}\nμ = ${mu.toFixed(2)}  σ = ${sigma.toFixed(2)}\nballs ${String(done).padStart(3, " ")} / ${BALLS}`;
      if (s !== lastStats && stats.current) { lastStats = s; stats.current.textContent = s; }
    };

    /** One simulation step and frame; sleeps when the run is over and the board has stopped leaning. */
    const tick = (now: number) => {
      raf = 0;
      if (!seen || document.hidden) { last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      if (calm() && state !== "done") { lean = leanT; settle(); draw(); last = 0; return; } // performance mode switched on mid-pour: the full board, still
      let busy = false;
      if (Math.abs(leanT - lean) > 0.003) { lean += (leanT - lean) * (1 - Math.exp(-dt * 6)); busy = true; } else lean = leanT;
      if (state === "pour") {
        if (spawned < BALLS) { acc += dt; while (acc > 0.06 && spawned < BALLS) { acc -= 0.06; spawn(); } }
        for (let i = flying.length - 1; i >= 0; i--) if (!advance(flying[i], dt)) flying.splice(i, 1);
        if (flying.length || spawned < BALLS) busy = true;
        else { state = "done"; if (live.current) live.current.textContent = `All ${BALLS} balls landed. Mean bin ${mean().toFixed(1)}.`; }
      } else if (state === "drain") {
        drainT += dt;
        for (let i = falling.length - 1; i >= 0; i--) {
          const b = falling[i];
          b.t += dt; if (b.t < 0) continue;
          b.vy += grav * dt; b.y += b.vy * dt; b.x += b.vx * dt;
          if (b.y > c.height + B.d * 2) falling.splice(i, 1);
        }
        if (!falling.length || drainT > 2.2) { falling = []; start(); }
        busy = true;
      }
      draw();
      if (busy) raf = requestAnimationFrame(tick); else last = 0;
    };
    const kick = () => { if (!raf && seen && !document.hidden) raf = requestAnimationFrame(tick); };
    /** The mean bin of the balls that landed. */
    const mean = () => { let n = 0, s = 0; counts.forEach((k, i) => { n += k; s += k * i; }); return n ? s / n : 0; };

    /** Empties the bins and starts a fresh pour. */
    const start = () => {
      counts = new Array(ROWS + 1).fill(0); flying = []; spawned = 0; acc = 0; state = "pour";
      binG.setTransform(1, 0, 0, 1, 0, 0); binG.clearRect(0, 0, binL.width, binL.height);
    };
    /** Fills the bins at once with a whole run (the still for reduced motion, and after a resize). */
    const settle = () => {
      start();
      const r = calm() ? prng(11) : rand;
      for (let i = 0; i < BALLS; i++) { const s = take(drop(prob(leanT), r)); if (s) put(binG, s[0], s[1]); }
      spawned = BALLS; state = "done";
    };
    /** Opens the floor: every ball tumbles out, lowest rows first, then a new pour begins. */
    const rerun = () => {
      if (live.current) live.current.textContent = "";
      if (calm()) { lean = leanT; settle(); draw(); return; }
      if (state === "drain") return;
      falling = [];
      for (let bin = 0; bin <= ROWS; bin++) for (let k = 0; k < counts[bin]; k++) {
        const [x, y] = slot(B, bin, k);
        falling.push({ x, y, vx: (rand() - 0.5) * B.d * 3, vy: 0, t: -(Math.floor(k / 3) * 0.022 + rand() * 0.05) });
      }
      for (const b of flying) if (!b.fall) falling.push({ x: b.x, y: b.y, vx: 0, vy: 0, t: 0 });
      flying = []; counts.fill(0);
      binG.setTransform(1, 0, 0, 1, 0, 0); binG.clearRect(0, 0, binL.width, binL.height);
      state = "drain"; drainT = 0;
      kick();
    };

    /** Sizes the canvas (DPR capped lower on touch screens), lays the board out and rebuilds its layers. */
    const fit = (keepRun: boolean) => {
      const r = c.getBoundingClientRect();
      D = Math.min(devicePixelRatio || 1, matchMedia("(pointer: coarse)").matches ? 1.25 : 1.5);
      c.width = Math.max(1, Math.round(r.width * D)); c.height = Math.max(1, Math.round(r.height * D));
      B = layout(c.width, c.height);
      grav = (2 * B.dy) / (tau * tau);
      pile = [];
      for (let i = 0; i < 5; i++) { // the hopper's visible pile, bottom row first
        const y = B.neckY - (i + 0.6) * B.d * 0.9, hw = B.d * 0.85 + ((B.bw * 0.4 - B.d * 0.85) * (B.neckY - y)) / (B.neckY - B.by - B.d * 1.6) - B.d * 0.55;
        const n = Math.max(1, Math.floor((2 * hw) / B.d));
        for (let q = 0; q < n; q++) pile.push([B.cx + (q - (n - 1) / 2) * B.d, y]);
      }
      paintStatic();
      if (keepRun || calm()) settle(); else start(); // a resize keeps a full board rather than replaying the pour
      draw();
      kick();
    };

    api.current = {
      lean: (v) => { slider = v; leanT = v; if (calm()) { lean = v; settle(); draw(); } else kick(); },
      rerun,
    };

    const pt = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return (e.clientX - r.left) * D; };
    const onMove = (e: PointerEvent) => {
      leanT = Math.max(-1, Math.min(1, (pt(e) - B.cx) / (B.bw * 0.55)));
      if (calm()) { lean = leanT; draw(); } else kick();
    };
    const onLeave = () => { leanT = slider; if (calm()) { lean = leanT; draw(); } else kick(); };
    const onDown = (e: PointerEvent) => { onMove(e); rerun(); };
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerdown", onDown);
    c.addEventListener("pointerleave", onLeave);
    c.addEventListener("pointercancel", onLeave);
    const onVis = () => { if (!document.hidden) { last = 0; kick(); } };
    document.addEventListener("visibilitychange", onVis);
    const io = new IntersectionObserver(([en]) => { seen = en.isIntersecting; if (seen) { last = 0; kick(); } });
    io.observe(host);
    let first = true;
    const ro = new ResizeObserver(() => { fit(!first); first = false; });
    ro.observe(c);
    // the look changed under an open window: repaint in its colours (with a full board, as after a resize)
    const mo = new MutationObserver(() => { pal = palette(host); paintStatic(); settle(); draw(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-design", "data-theme"] });

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect(); mo.disconnect();
      c.removeEventListener("pointermove", onMove);
      c.removeEventListener("pointerdown", onDown);
      c.removeEventListener("pointerleave", onLeave);
      c.removeEventListener("pointercancel", onLeave);
      document.removeEventListener("visibilitychange", onVis);
      api.current = null;
      bgL.width = bgL.height = binL.width = binL.height = sprite.width = sprite.height = 0;
    };
  }, []);

  return (
    <div className="gt" ref={wrap}>
      <div className="gt-copy">
        <h3 className="g-title">Galton Board</h3>
        <p className="g-help">Each ball takes ten left-or-right bounces. Together they draw a bell curve. Lean the board and every bounce favours that side.</p>
        <pre className="gt-stats" ref={stats} aria-hidden="true" />
        <label className="gt-lean">
          <span className="label">Lean</span>
          <input type="range" min={-1} max={1} step={0.05} defaultValue={0} onInput={(e) => api.current?.lean(Number(e.currentTarget.value))} />
        </label>
        <button type="button" className="btn" onClick={() => api.current?.rerun()}><Ic name="rotate-ccw" />Drop again</button>
        <p className="sr-only" role="status" ref={live} />
      </div>
      <div className="gt-stage">{/* the canvas sits absolutely inside, so its pixel size never feeds back into the grid */}
        <canvas className="gt-board" ref={cv} role="img" aria-label="A Galton board: balls fall through ten rows of pegs into eleven bins and heap up into a bell curve" />
      </div>
    </div>
  );
}

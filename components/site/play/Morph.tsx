"use client";
import { useEffect, useRef } from "react";
import { FORM_NAMES, burst, makeSim, prng, sampleMask, settleSim, stepSim, type Form, type Sim } from "@/lib/play/morph";
import { Icon as Ic } from "../Glyph";
import "./morph.css";

const CX = 0.62; // the sculpture's centre as a fraction of the stage width (the copy sits on the left)
const CAPTION = ["RK, the monogram", "A chip", "A lambda", "A frame"];

/** Draws form k white on black into an S*S context: RK in the look's display face, then a chip, a lambda, a frame. */
function drawForm(g: CanvasRenderingContext2D, k: number, S: number, face: string) {
  g.fillStyle = "#000"; g.fillRect(0, 0, S, S);
  g.fillStyle = "#fff"; g.strokeStyle = "#fff";
  const u = S / 100;
  if (k === 0) {
    g.font = `800 ${62 * u}px ${face}, "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("RK", 50 * u, 52 * u);
  } else if (k === 1) {
    g.fillRect(24 * u, 24 * u, 52 * u, 52 * u);
    g.fillStyle = "#000"; g.fillRect(36 * u, 36 * u, 28 * u, 28 * u);
    g.fillStyle = "#fff"; g.fillRect(42 * u, 42 * u, 16 * u, 16 * u);
    for (let i = 0; i < 8; i++) {
      const p = 27.5 * u + i * 6.2 * u;
      g.fillRect(p, 12 * u, 3 * u, 10 * u); g.fillRect(p, 78 * u, 3 * u, 10 * u);
      g.fillRect(12 * u, p, 10 * u, 3 * u); g.fillRect(78 * u, p, 10 * u, 3 * u);
    }
  } else if (k === 2) {
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = 12 * u;
    g.beginPath(); g.moveTo(26 * u, 18 * u); g.quadraticCurveTo(40 * u, 14 * u, 46 * u, 30 * u); g.lineTo(76 * u, 84 * u); g.stroke();
    g.beginPath(); g.moveTo(53 * u, 44 * u); g.lineTo(26 * u, 84 * u); g.stroke();
  } else {
    g.lineWidth = 11 * u; g.strokeRect(20 * u, 24 * u, 60 * u, 56 * u);
    g.lineWidth = 2.5 * u; g.strokeRect(31 * u, 35 * u, 38 * u, 34 * u);
    g.lineWidth = 2.2 * u; g.beginPath(); g.moveTo(30 * u, 19 * u); g.lineTo(50 * u, 7 * u); g.lineTo(70 * u, 19 * u); g.stroke();
    g.beginPath(); g.arc(50 * u, 7 * u, 2.6 * u, 0, Math.PI * 2); g.fill();
  }
}

/** Form k as a sampled solid of n points (the mask is read back from a small canvas). */
function formOf(k: number, n: number, face: string, seed: number): Form {
  const S = 160, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  drawForm(g, k, S, face);
  const d = g.getImageData(0, 0, S, S).data, fill = new Uint8Array(S * S);
  for (let i = 0; i < S * S; i++) fill[i] = d[i * 4] > 127 ? 1 : 0;
  return sampleMask(fill, S, n, prng(seed));
}

/** The look's ink and accent as canvas colours (resolved through a probe element). */
function inks(el: HTMLElement) {
  const probe = document.createElement("i");
  probe.style.display = "none";
  el.append(probe);
  const read = (v: string) => { probe.style.color = v; return getComputedStyle(probe).color; };
  const out = { ink: read("var(--fg)"), dust: read("var(--accent)") };
  probe.remove();
  return out;
}

/** The Particle Morph toy: a sculpture of particles on a plinth, in the look's ink, that holds the RK monogram; a tap
 *  (or Next form) bursts it apart and every particle streams back, bottom first, into the next form: a chip, a lambda,
 *  a frame. The camera follows the pointer. Canvas 2D, about 2,400 particles (half on touch screens); the loop runs
 *  only while it is on screen and something moves, and settles to a still after a few quiet seconds. */
export default function Morph() {
  const stage = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const cap = useRef<HTMLSpanElement>(null);
  const idx = useRef<HTMLSpanElement>(null);
  const api = useRef<(() => void) | null>(null);

  useEffect(() => {
    const host = stage.current!, c = cv.current!, g = c.getContext("2d")!;
    const calm = () => document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const face = getComputedStyle(host).getPropertyValue("--font-d").trim() || getComputedStyle(host).fontFamily;
    let W = 1, H = 1, dpr = 1, N = 0, sim: Sim | null = null, col = inks(host);
    let raf = 0, last = 0, seen = true, quiet = 0, yaw = 0.3, pitch = 0.1;
    const ptr = { dx: 0, dy: 0, in: false, x0: 0, y0: 0, down: false };

    /** (Re)builds the particles for the stage size: fewer on touch screens and small stages. */
    const alloc = () => {
      const coarse = matchMedia("(pointer: coarse)").matches;
      const n = Math.round(Math.max(900, Math.min(coarse ? 1300 : 2600, (W * H) / 150)));
      if (n === N && sim) return;
      N = n;
      const NS = Math.floor(n * 0.9), cur = sim?.cur ?? 0;
      sim = makeSim(n, [0, 1, 2, 3].map((k) => formOf(k, NS, face, 7 + k)), prng(1234), cur);
      if (calm()) settleSim(sim);
    };

    /** Draws every particle with the current camera, nearer ones larger and brighter. */
    const draw = () => {
      if (!sim) return;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      const scale = Math.min(H * 0.3, W * 0.2) * dpr, ox = W * CX * dpr, oy = H * 0.44 * dpr;
      const px = Math.max(1.2, Math.min(2.2, W / 520)) * dpr;
      // project() inlined: the camera's trig once per frame, no per-particle allocation
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), dist = 4.2;
      for (let i = 0; i < sim.N; i++) {
        if (i === 0) g.fillStyle = col.ink; else if (i === sim.NS) g.fillStyle = col.dust; // sculpture first, then the dust
        const o = i * 3, mx = sim.P[o], my = sim.P[o + 1], mz = sim.P[o + 2];
        const qx = cy * mx + sy * mz, qz0 = -sy * mx + cy * mz, qy = cp * my - sp * qz0, qz = sp * my + cp * qz0;
        const k = dist / Math.max(dist + qz, 0.2), sd = sim.seed[i], s = Math.max(1, px * k * (0.65 + 0.7 * sd));
        g.globalAlpha = Math.max(0.06, Math.min(1, (0.4 + 0.5 * sd) * k * k));
        g.fillRect(ox + qx * k * scale - s / 2, oy - qy * k * scale - s / 2, s, s);
      }
      g.globalAlpha = 1;
    };

    /** One frame: the camera eases toward the pointer (or a slow sway), the particles step; sleeps once the form is
     *  built and nothing has happened for a few seconds, or when off screen. */
    const tick = (now: number) => {
      raf = 0;
      if (!sim || !seen || document.hidden) { last = 0; return; }
      if (calm()) { settleSim(sim); draw(); last = 0; return; } // performance mode switched on mid-flight: the finished form, still
      const dt = last ? Math.min(0.033, (now - last) / 1000) : 1 / 60;
      last = now;
      const moving = stepSim(sim, dt), t = sim.t;
      const ty = ptr.in ? 0.3 + ptr.dx * 0.75 : 0.3 + 0.32 * Math.sin(t * 0.23), tp = ptr.in ? 0.1 + ptr.dy * 0.22 : 0.1 + 0.04 * Math.sin(t * 0.31);
      yaw += (ty - yaw) * Math.min(1, dt * 2.5); pitch += (tp - pitch) * Math.min(1, dt * 2.5);
      draw();
      quiet = moving || ptr.in ? 0 : quiet + dt;
      if (quiet < 5) raf = requestAnimationFrame(tick); else last = 0;
    };
    const kick = () => { quiet = 0; if (!raf && seen && !document.hidden && !calm()) raf = requestAnimationFrame(tick); };

    /** Shows which form is up (also announced politely). */
    const caption = () => {
      const k = sim?.cur ?? 0;
      if (idx.current) idx.current.textContent = `0${k + 1} / 0${FORM_NAMES.length}`;
      if (cap.current) cap.current.textContent = CAPTION[k];
    };
    /** Bursts into the next form (a still swap under reduced motion). */
    const next = () => {
      if (!sim) return;
      const k = (sim.cur + 1) % FORM_NAMES.length;
      if (calm()) { sim.cur = k; settleSim(sim); draw(); } else { burst(sim, k); kick(); }
      caption();
    };
    api.current = next;

    /** Sizes the canvas to the stage (DPR capped) and reallocates when the density bracket changes. */
    const fit = () => {
      const r = host.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      dpr = Math.min(devicePixelRatio || 1, matchMedia("(pointer: coarse)").matches ? 1.25 : 1.5);
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      alloc();
      draw();
      kick();
    };

    const at = (e: PointerEvent) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const onMove = (e: PointerEvent) => {
      const [x, y] = at(e);
      ptr.dx = x / W - CX; ptr.dy = y / H - 0.5; ptr.in = e.pointerType === "mouse" || ptr.down;
      if (!calm()) kick();
    };
    const onDown = (e: PointerEvent) => { const [x, y] = at(e); ptr.down = true; ptr.x0 = x; ptr.y0 = y; onMove(e); };
    const onUp = (e: PointerEvent) => {
      const [x, y] = at(e), was = ptr.down;
      ptr.down = false;
      if (e.pointerType !== "mouse") ptr.in = false;
      if (was && Math.hypot(x - ptr.x0, y - ptr.y0) < 10 && !(e.target as Element).closest("button")) next(); // a tap, not a drag
    };
    const onLeave = () => { ptr.in = false; ptr.down = false; };
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointercancel", onLeave);
    const onVis = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", onVis);
    const io = new IntersectionObserver(([en]) => { seen = en.isIntersecting; if (seen) kick(); });
    io.observe(host);
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    const mo = new MutationObserver(() => { col = inks(host); draw(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-design", "data-theme"] });
    caption();
    // RK is sampled from text: once the display face has loaded, sample it again so the monogram is the real one
    let alive = true;
    if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(() => {
      if (!alive || !sim) return;
      sim.forms[0] = formOf(0, sim.NS, face, 7);
      if (calm()) { if (sim.cur === 0) { settleSim(sim); draw(); } } else if (sim.cur === 0) { burst(sim, 0); kick(); }
    }, () => {});

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect(); mo.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointercancel", onLeave);
      document.removeEventListener("visibilitychange", onVis);
      api.current = null;
      c.width = c.height = 0;
    };
  }, []);

  return (
    <div className="mo" ref={stage}>
      <div className="mo-hall" aria-hidden="true"><i className="mo-plinth" /></div>
      <canvas className="mo-cv" ref={cv} aria-hidden="true" />
      <div className="mo-copy">
        <h3 className="g-title">Particle Morph</h3>
        <p className="g-help">A sculpture made of particles. Tap it and it bursts apart, then rebuilds itself, bottom first, as the next form. Move the pointer to walk around it.</p>
      </div>
      <p className="mo-cap" aria-live="polite"><span className="mo-idx" ref={idx} /><span className="mo-ttl" ref={cap} /></p>
      <button type="button" className="btn mo-next" onClick={() => api.current?.()}><Ic name="shuffle" />Next form</button>
    </div>
  );
}

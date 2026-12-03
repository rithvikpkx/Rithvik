"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { rehost } from "@/lib/shader/runtime";
import { NOPS, INK, add, comb, drop, makeBath, pack, step, swirl, type Bath } from "./bath";
import { addMend, advance, firstSeam, gild, strike, type Seam } from "./mend";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
const REST: [number, number] = [0.3, 0.78]; // the lamp's resting place, host fractions, y up: high over the copy
/** Each contact button drops its own colour into the bath. */
const BUTTON_INK: Record<string, number> = { email: INK.indigo, github: INK.sumi, linkedin: INK.beni, resume: INK.gold };
/** Clicks on these never break the piece (they do their own thing). */
const NO_STRIKE = "a, button, input, textarea, select, label, [contenteditable='true'], .pt";

/** Kintsugi's mount(): one rAF loop, running only while something moves, drives the page's single shader in whichever
 *  place is on screen. In the hero (u_mode 0) it eases the lamp toward the pointer, runs gold into the seams and
 *  breaks the piece on a click; in Contact (u_mode 1) it grows, fades and combs the ink bath, drops ink on a tap and a
 *  colour per contact button, and plays a short welcome of drops the first time the bath is seen. An observer moves
 *  the canvas (lib/shader rehost) to the hero or the bath, whichever shows more. Everything is undone on unmount. */
export function useKintsugiMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const hero = el?.querySelector<HTMLElement>("#top"), glazeHost = el?.querySelector<HTMLElement>("#kt-glaze");
    const tray = el?.querySelector<HTMLElement>(".kt-tray"), bathHost = el?.querySelector<HTMLElement>("#kt-bath");
    const copyEl = el?.querySelector<HTMLElement>(".ly-hero-copy"), gloss = el?.querySelector<HTMLElement>(".kt-gloss");
    if (!el || !hero || !glazeHost) return;
    const offs: (() => void)[] = [];
    const on = (t: EventTarget, ev: string, fn: EventListener, o?: AddEventListenerOptions) => { t.addEventListener(ev, fn, o); offs.push(() => t.removeEventListener(ev, fn, o)); };

    // ---- the glaze: host size, the copy column, the lamp and the seams ----
    let W = 1, H = 1;
    const copy: [number, number, number, number] = [0, 0, 0, 0];
    const lamp = { x: REST[0], y: REST[1], tx: REST[0], ty: REST[1] };
    const seams: Seam[] = [];
    const SEG = new Float32Array(NOPS * 4);
    /** Reads the hero box and the copy column in it (fractions, y up, padded), and fits the first seam to the layout. */
    const measure = () => {
      const r = glazeHost.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      W = r.width; H = r.height;
      let bottom = 0.5;
      if (copyEl) {
        const c = copyEl.getBoundingClientRect(), pad = 14;
        copy[0] = (c.left - pad - r.left) / W; copy[2] = (c.right + pad - r.left) / W;
        copy[1] = 1 - (c.bottom + pad - r.top) / H; copy[3] = 1 - (c.top - pad - r.top) / H;
        bottom = (c.bottom - r.top) / H;
      }
      const arms = firstSeam(W / H, bottom);
      if (seams[0]?.fixed) seams[0].arms = arms;
      else seams.unshift({ arms, k: calm() ? 1 : 0, dir: calm() ? 0 : 1, fixed: true }); // calm: arrives already mended
    };
    measure();

    // ---- the bath ----
    const bathBox = () => { const r = bathHost?.getBoundingClientRect(); return r && r.height > 1 ? r : null; };
    const b0 = bathBox();
    const bath: Bath = makeBath(b0 ? b0.width / b0.height : 2.2);
    const A = new Float32Array(NOPS * 4), B = new Float32Array(NOPS * 4);
    /** Client px to bath units (height 1, y up, like gl_FragCoord / u_res.y). */
    const toBath = (cx: number, cy: number): [number, number] | null => {
      const r = bathBox();
      return r ? [(cx - r.left) / r.height, 1 - (cy - r.top) / r.height] : null;
    };

    // ---- uniforms: only the place on screen is pushed (each push asks the runtime for one frame) ----
    let mode: 0 | 1 = 0;
    /** Sends the current mode's state to the shader. */
    const push = (now: number) => {
      if (mode === 0) {
        setUniform("u_lamp", [lamp.x, lamp.y]);
        setUniform("u_copy", copy);
        setUniform("u_a", SEG);
        setUniform("u_n", gild(seams, W, H, SEG));
        setUniform("u_mode", 0);
      } else {
        setUniform("u_n", pack(bath, now, A, B));
        setUniform("u_a", A);
        setUniform("u_b", B);
        setUniform("u_mode", 1);
      }
    };

    // ---- the loop ----
    let raf = 0, last = 0;
    let drag: { id: number; sx: number; sy: number; lx: number; ly: number; moved: number; fine: boolean } | null = null;
    /** One frame: advance the visible place's state, push it, and keep going only while it still moves. */
    const tick = (now: number) => {
      raf = 0;
      const still = calm(), dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      let busy = false;
      if (mode === 0) {
        if (still) { lamp.x = lamp.tx = REST[0]; lamp.y = lamp.ty = REST[1]; }
        const e = 1 - Math.exp(-dt * 7);
        lamp.x += (lamp.tx - lamp.x) * e; lamp.y += (lamp.ty - lamp.y) * e;
        if (Math.abs(lamp.tx - lamp.x) + Math.abs(lamp.ty - lamp.y) > 0.0008) busy = true;
        if (still) seams.forEach((s) => { if (s.dir > 0) { s.k = 1; s.dir = 0; } });
        else busy = advance(seams, dt) || busy;
        gloss?.style.setProperty("--gx", `${(lamp.x * 100).toFixed(1)}%`);
        gloss?.style.setProperty("--gy", `${((1 - lamp.y) * 100).toFixed(1)}%`);
      } else if (!still) busy = step(bath, now, dt);
      push(now);
      if (busy && !still) raf = requestAnimationFrame(tick);
      else last = 0;
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(tick); };

    // ---- hero: the lamp follows the pointer; a click breaks the piece ----
    const aim = (e: PointerEvent) => {
      const r = glazeHost.getBoundingClientRect();
      lamp.tx = Math.min(1.1, Math.max(-0.1, (e.clientX - r.left) / r.width));
      lamp.ty = Math.min(1.1, Math.max(-0.1, 1 - (e.clientY - r.top) / r.height));
    };
    on(hero, "pointermove", ((e: PointerEvent) => { if (e.pointerType !== "touch" && !calm()) { aim(e); go(); } }) as EventListener, { passive: true });
    on(hero, "pointerdown", ((e: PointerEvent) => { if (!calm()) { aim(e); go(); } }) as EventListener, { passive: true });
    on(hero, "pointerleave", () => { lamp.tx = REST[0]; lamp.ty = REST[1]; go(); });
    on(hero, "click", ((e: MouseEvent) => {
      const t = e.target as Element | null;
      if (calm() || mode !== 0 || t?.closest?.(NO_STRIKE) || String(getSelection() ?? "")) return;
      const r = glazeHost.getBoundingClientRect();
      addMend(seams, strike((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r.width, r.height));
      go();
    }) as EventListener);

    // ---- the bath: tap = a drop, drag (mouse or pen) = a comb, a contact button = its own colour ----
    let ink = 0, quietUntil = 0, welcomed = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    /** Queues an op into the bath (instantly, full size, for calm visitors) and asks for frames. */
    const put = (op: Parameters<typeof add>[1]) => { add(bath, op, performance.now(), calm()); if (mode === 1) go(); };
    if (tray) {
      on(tray, "pointerdown", ((e: PointerEvent) => {
        if ((e.target as Element | null)?.closest?.("a, button, input, textarea")) return;
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0, fine: e.pointerType !== "touch" };
        // a mouse or pen keeps combing past the tray's edge and always reports its release here (touch stays free to scroll)
        if (drag.fine) try { tray.setPointerCapture(e.pointerId); } catch { /* not capturable: fine, the comb just stops at the edge */ }
        quietUntil = performance.now() + 6000;
      }) as EventListener);
      on(tray, "pointermove", ((e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id || !drag.fine || calm()) return;
        const d = Math.hypot(e.clientX - drag.lx, e.clientY - drag.ly);
        if (d < 22) return; // one comb op per ~22px of travel keeps the op budget for ink
        const a = toBath(drag.lx, drag.ly), b = toBath(e.clientX, e.clientY);
        if (a && b) {
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
          put(comb((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / len, (b[1] - a[1]) / len, len * 1.2, 0.025, Math.max(0.025, len * 1.2)));
        }
        drag.lx = e.clientX; drag.ly = e.clientY; drag.moved += d;
      }) as EventListener);
      const up = ((e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (drag.moved < 6 && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) {
          const p = toBath(e.clientX, e.clientY);
          if (p) { put(drop(p[0], p[1], ink % 2 ? 0.07 : 0.055, ink % 2 ? INK.water : INK.sumi, 0.8)); ink++; }
        }
        drag = null;
        if (mode === 1) go();
      }) as EventListener;
      on(tray, "pointerup", up);
      on(tray, "pointercancel", () => { drag = null; }); // a touch that became a scroll is not a tap
      on(tray, "click", ((e: MouseEvent) => {
        const n = (e.target as Element | null)?.closest?.<HTMLElement>(".cl-node");
        const k = n && [...n.classList].find((c) => c.startsWith("cl-") && c !== "cl-node")?.slice(3);
        if (!n || !k || !(k in BUTTON_INK)) return;
        const r = n.getBoundingClientRect(), p = toBath(r.left + r.width / 2, r.top + r.height / 2);
        if (p) put(drop(p[0], p[1], 0.075, BUTTON_INK[k], 0.75, 1100));
        quietUntil = performance.now() + 4000;
      }) as EventListener);
    }

    /** The first time the bath is seen: a handful of drops at one well (sumi and clear water by turns), then a swirl
     *  that turns the rings into a spiral. Then nothing: a still bath costs nothing. */
    const welcome = () => {
      if (welcomed || calm() || !bathHost) return;
      welcomed = true;
      const r = bathBox(), asp = r ? r.width / r.height : 2.2;
      const wx = asp * (0.62 + Math.random() * 0.22), wy = 0.3 + Math.random() * 0.4;
      const seq: [number, number][] = [[INK.sumi, 0.85], [INK.water, 1], [INK.sumi, 0.55], [INK.water, 1], [INK.indigo, 0.6], [INK.water, 1], [INK.sumi, 0.7]];
      seq.forEach(([k, dens], i) => timers.push(setTimeout(() => {
        if (performance.now() < quietUntil || document.hidden) return; // the visitor is at the bath: stay out of the way
        put(drop(wx + (Math.random() - 0.5) * 0.012, wy + (Math.random() - 0.5) * 0.012, k ? 0.05 + Math.random() * 0.02 : 0.065 + Math.random() * 0.02, k, dens));
      }, 500 + i * 850)));
      timers.push(setTimeout(() => {
        if (performance.now() < quietUntil || document.hidden) return;
        const a = Math.random() * Math.PI * 2;
        put(swirl(wx + Math.cos(a) * 0.16, wy + Math.sin(a) * 0.12, (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random()), 0.2));
      }, 500 + seq.length * 850 + 600));
    };

    // ---- which place gets the canvas: the hero or the bath, whichever shows more ----
    const ratio = new Map<Element, number>();
    const choose = () => {
      const g = ratio.get(glazeHost) ?? 0, b = bathHost ? ratio.get(bathHost) ?? 0 : 0;
      if (!g && !b) return; // neither on screen: leave the canvas where it is
      const want: 0 | 1 = b > g ? 1 : 0;
      if (want === mode) return;
      mode = want;
      push(performance.now()); // the new place's uniforms first, so rehost's immediate frame draws the right picture
      rehost(want ? bathHost! : glazeHost);
      if (want) welcome();
      go();
    };
    const io = new IntersectionObserver((en) => { en.forEach((e) => ratio.set(e.target, e.isIntersecting ? e.intersectionRatio : 0)); choose(); }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    io.observe(glazeHost);
    if (bathHost) io.observe(bathHost);

    // ---- size changes: re-measure the copy column; the bath keeps its ops (bath units follow the height) ----
    const ro = new ResizeObserver(() => { measure(); go(); });
    ro.observe(glazeHost);
    if (copyEl) ro.observe(copyEl);
    document.fonts?.ready.then(() => { measure(); go(); });
    const mo = new MutationObserver(go); // performance mode toggled: settle to the still
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    push(performance.now());
    go();
    return () => {
      offs.forEach((f) => f()); timers.forEach(clearTimeout);
      io.disconnect(); ro.disconnect(); mo.disconnect(); cancelAnimationFrame(raf);
    };
  }, [root, setUniform]);
}

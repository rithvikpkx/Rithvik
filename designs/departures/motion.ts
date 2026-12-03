"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { calm, flapBoard } from "./board";
import { riftGrid, riftPaths, riftProgress, type Rift } from "./rift";

/** A press on one of these is its own action, never a wave across the board. */
const OWN = "a, button, input, textarea, select, label, summary, [data-edit], [role='button'], .pt-node, .cl-node, .dp-name";
const EVENTS = 10; // flutter slots in the shader (u_ev)
const WAVE = 820, FLIP = 0.36; // px/s a flutter spreads, s one flap takes (both as in the shader)

/** Hermite smoothstep. */
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Departures' one effect, three jobs, all undone on unmount.
 *  The board (hero shader): the hall lamp eases after the pointer and back to its place top right; flaps the pointer
 *  brushes fall once, and a press on the board sends a wave of falling flaps out from it. One rAF, alive only while
 *  the lamp moves or a flap is falling (the shader draws on demand).
 *  Rift: scrolling from the hero tears it into cells along a jagged line; cells shrink, burn orange where they touch a
 *  hole and drop out, opening onto the first section, which sits under the hero's foot (`data-dp-rift` gives it the
 *  overlap). It is the scroll itself (nothing is held or hijacked), so it reverses on the way back up.
 *  Titles: each section title is a flap row that deals itself in the first time it comes into view; the mouse
 *  flutters the flaps it brushes. Calm (reduced motion, `html.lite`): the lamp hangs at rest, no tear, no overlap,
 *  the titles show their words. */
export function useDeparturesMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const hero = el?.querySelector<HTMLElement>("#top"), host = el?.querySelector<HTMLElement>("#dp-world");
    if (!el || !hero || !host) return;
    const sec = hero.nextElementSibling instanceof HTMLElement ? hero.nextElementSibling : null; // the Rift opens onto it
    const edge = hero.querySelector<HTMLElement>(".dp-rift-edge"), glow = hero.querySelector<HTMLElement>(".dp-rift-glow");

    // ───────── the board ─────────
    const ev = new Float32Array(EVENTS * 4);
    for (let i = 0; i < EVENTS; i++) ev[i * 4 + 2] = -1e3; // long finished
    const t0 = performance.now(), clock = () => (performance.now() - t0) / 1000; // the board's own clock (u_now), seconds
    let W = 1, H = 1, pitch = 24, slot = 0, raf = 0, last = 0, seen = true, mRaf = 0, tries = 0;
    let lamp: [number, number, number] = [0, 0, 0.55], lampT: [number, number, number] = [0, 0, 0.55], held = false;
    let prev = { x: -1e4, y: -1e4, t: 0 };

    /** Where the lamp hangs with nobody near: top right, over the board, dimmer. */
    const rest = (): [number, number, number] => [W * 0.8, H * 0.06, 0.55];
    /** Hands lamp, clock and flutters to the shader (each set asks the on-demand canvas for one frame). */
    const push = (now: number) => { setUniform("u_lamp", lamp); setUniform("u_now", now); setUniform("u_ev", ev); };
    /** True while some flutter still has a flap falling somewhere within its reach. */
    const falling = (now: number) => {
      for (let i = 0; i < EVENTS; i++) if (now - ev[i * 4 + 2] < FLIP + ev[i * 4 + 3] / WAVE) return true;
      return false;
    };
    /** One step: the lamp eases toward its target and the clock runs while flaps fall; stops once all is still. */
    const tick = (ts: number) => {
      raf = 0;
      if (calm()) { lamp = rest(); push(0); last = 0; return; }
      const dt = last ? Math.min(0.05, (ts - last) / 1000) : 1 / 60, k = 1 - Math.exp(-dt * 7);
      last = ts;
      lamp = [lamp[0] + (lampT[0] - lamp[0]) * k, lamp[1] + (lampT[1] - lamp[1]) * k, lamp[2] + (lampT[2] - lamp[2]) * k];
      const now = clock(), easing = Math.abs(lampT[0] - lamp[0]) + Math.abs(lampT[1] - lamp[1]) > 0.5 || Math.abs(lampT[2] - lamp[2]) > 0.004;
      if (!easing) lamp = [...lampT];
      push(now);
      if ((easing || falling(now)) && seen && !document.hidden) raf = requestAnimationFrame(tick); else last = 0;
    };
    /** Starts the loop if it is idle. */
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
    /** Starts a flutter: flaps within `reach` px of (x, y) fall once, in a wave spreading from there. */
    const spawn = (x: number, y: number, reach: number) => {
      const i = slot++ % EVENTS;
      ev[i * 4] = x; ev[i * 4 + 1] = y; ev[i * 4 + 2] = clock(); ev[i * 4 + 3] = reach;
      kick();
    };
    /** Sizes the board to the hero and settles the lamp at rest if nobody holds it. */
    const measureBoard = () => {
      mRaf = 0;
      const r = host.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      W = r.width; H = r.height; pitch = W < 640 ? 20 : 24;
      if (!setUniform("u_cell", pitch)) { if (tries++ < 60) mRaf = requestAnimationFrame(measureBoard); return; } // the canvas may mount a beat later (or there is no WebGL)
      if (!held) { lampT = rest(); if (calm() || lamp[0] === 0) lamp = [...lampT]; }
      push(clock());
      kick();
    };
    /** A pointer position in the board's own CSS px. */
    const local = (e: MouseEvent) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    /** The lamp follows the pointer; a mouse (or a dragging touch) brushes the flaps under it as it goes. */
    const move = (e: PointerEvent) => {
      if (calm()) return;
      const [x, y] = local(e);
      held = true; lampT = [x, y, 1];
      if (e.pointerType === "mouse" || e.buttons) { // a touch only brushes while it drags
        const n = performance.now();
        if (Math.hypot(x - prev.x, y - prev.y) > pitch * 1.4 || n - prev.t > 240) { spawn(x, y, pitch * 1.6); prev = { x, y, t: n }; }
      }
      kick();
    };
    /** The pointer has left the board: the lamp drifts back to its place. */
    const leave = () => { held = false; lampT = rest(); kick(); };
    /** A click on the board itself (not on one of its controls) sends a wave of falling flaps out from it. */
    const press = (e: MouseEvent) => {
      if (calm() || e.button !== 0 || (e.target as Element | null)?.closest?.(OWN)) return;
      const [x, y] = local(e);
      spawn(x, y, Math.max(W, H) * 0.9);
    };

    // ───────── Rift ─────────
    let grid: Rift | null = null, armed = false, sraf = 0, lastP = -1, bottom = 0, vh = 1, head = 64, overlap = 0;
    /** Takes every clip off the hero and hides the burning edge. */
    const whole = () => {
      hero.style.removeProperty("clip-path"); hero.removeAttribute("data-dp-torn");
      edge?.style.removeProperty("clip-path"); glow?.style.removeProperty("clip-path");
      hero.style.removeProperty("--dp-tear");
    };
    /** Clips the hero to what is left of it at the current scroll (rAF-coalesced; quantised so a slow scroll does not
     *  rebuild identical paths). */
    const tear = () => {
      sraf = 0;
      if (!armed || !grid) return;
      const p = Math.round(riftProgress(scrollY, bottom, vh, head, overlap) * 500) / 500;
      if (p === lastP) return;
      lastP = p;
      if (p <= 0) return whole();
      hero.setAttribute("data-dp-torn", "");
      hero.style.setProperty("--dp-tear", smooth(0, 0.22, p).toFixed(3));
      if (p >= 1) { hero.style.clipPath = "inset(50%)"; return; } // gone: nothing to draw or to hit
      const P = riftPaths(grid, p);
      hero.style.clipPath = P.keep ? `path("${P.keep}")` : "inset(50%)";
      if (edge) edge.style.clipPath = P.edge ? `path("${P.edge}")` : "inset(50%)";
      if (glow) glow.style.clipPath = P.glow ? `path("${P.glow}")` : "inset(50%)";
    };
    /** One tear per frame, however many scroll events arrive. */
    const onScroll = () => { if (armed && !sraf) sraf = requestAnimationFrame(tear); };
    /** Re-cuts the hero after a resize: its box, where its foot is on the page, the overlap and the cell size. */
    const measureRift = () => {
      if (!armed || !sec) return;
      const r = hero.getBoundingClientRect(); // the layout box: a clip never changes it
      if (r.width < 2 || r.height < 2) return;
      vh = innerHeight; bottom = r.bottom + scrollY;
      head = parseFloat(getComputedStyle(el).getPropertyValue("--ly-head-h")) || 64;
      overlap = Math.max(0, -(parseFloat(getComputedStyle(sec).marginTop) || 0));
      const cell = Math.round(Math.min(44, Math.max(26, r.width / 36)));
      hero.style.setProperty("--dp-cell", `${cell}px`);
      grid = riftGrid(r.width, r.height, cell, r.height - Math.max(overlap, 120) * 0.55, Math.min(r.height, vh));
      lastP = -1; tear();
    };
    /** Arms the Rift (the first section slides under the hero's foot) or, when calm, puts everything back. */
    const arm = () => {
      armed = !!sec && !calm();
      const before = sec?.getBoundingClientRect().top ?? 0;
      el.toggleAttribute("data-dp-rift", armed);
      // the overlap moves everything below the hero; someone already down the page (a deep link, a mode switch)
      // stays on what they were reading
      const shift = (sec?.getBoundingClientRect().top ?? 0) - before;
      if (shift && scrollY > 0 && before < innerHeight * 0.5) scrollBy({ top: shift, behavior: "instant" });
      if (!armed) { cancelAnimationFrame(sraf); sraf = 0; grid = null; whole(); return; }
      measureRift();
    };

    // ───────── titles ─────────
    const titles = Array.from(el.querySelectorAll<HTMLElement>(".dp-ttl"));
    const boards = titles.map((t) => flapBoard(Array.from(t.querySelectorAll<HTMLElement>(".kn-l")), t));
    const startCalm = calm();
    boards.forEach((b) => b.reset(!startCalm));
    const deal = new IntersectionObserver((ens) => ens.forEach((en) => {
      if (!en.isIntersecting) return;
      deal.unobserve(en.target);
      boards[titles.indexOf(en.target as HTMLElement)]?.deal(0.05);
    }), { rootMargin: "0px 0px -26% 0px" }); // a title deals in once it is well on screen (and clear of the torn hero)
    if (!startCalm) titles.forEach((t) => deal.observe(t));

    /** Reduced motion or performance mode switched: settle into (or out of) the still at once. */
    const mode = () => {
      if (calm()) { cancelAnimationFrame(raf); raf = 0; last = 0; held = false; lamp = rest(); lampT = rest(); push(0); boards.forEach((b) => b.settle()); deal.disconnect(); }
      arm();
    };

    measureBoard();
    arm();
    const ro = new ResizeObserver(() => { measureBoard(); measureRift(); });
    ro.observe(hero);
    if (sec) ro.observe(sec);
    const io = new IntersectionObserver(([en]) => { seen = !!en?.isIntersecting; if (seen) kick(); });
    io.observe(hero);
    const mo = new MutationObserver(mode);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", mode);
    /** A tab coming back finishes whatever was falling. */
    const vis = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", vis);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", measureRift, { passive: true });
    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerleave", leave);
    hero.addEventListener("pointercancel", leave);
    hero.addEventListener("click", press);
    let alive = true;
    document.fonts?.ready.then(() => { if (alive) measureRift(); }); // the hero's height settles with its faces

    return () => {
      alive = false;
      cancelAnimationFrame(raf); cancelAnimationFrame(sraf); cancelAnimationFrame(mRaf);
      ro.disconnect(); io.disconnect(); mo.disconnect(); deal.disconnect();
      mq.removeEventListener("change", mode);
      document.removeEventListener("visibilitychange", vis);
      removeEventListener("scroll", onScroll); removeEventListener("resize", measureRift);
      hero.removeEventListener("pointermove", move); hero.removeEventListener("pointerleave", leave);
      hero.removeEventListener("pointercancel", leave); hero.removeEventListener("click", press);
      boards.forEach((b) => b.destroy());
      whole(); hero.style.removeProperty("--dp-cell");
      el.removeAttribute("data-dp-rift");
    };
  }, [root, setUniform]);
}

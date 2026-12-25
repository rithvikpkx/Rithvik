"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { MODES, START, readout, tune } from "./modes";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

const SETTLE_S = 2.6; // seconds thrown sand takes to find the nodal lines
const BOWED = 0.7; // how settled the sand can get while the plate is being bowed
const DWELL_MS = 140; // the pointer must rest on a new stop this long: a fast sweep doesn't throw the sand fourteen times
const LAMP: [number, number] = [-0.6, 0.5]; // the bench lamp, up and to the left of the plate
type Vec3 = [number, number, number];
/** Mode `i` as the vec3 the shader takes. */
const vec = (i: number): Vec3 => [MODES[i][0], MODES[i][1], MODES[i][2]];

/** Chladni's mount(): it plays the plate. Sliding a fine pointer across the hero tunes the mode (the dial's
 *  hysteresis, then a short dwell); a change throws the settled sand and `u_settle` eases back to 1; holding the
 *  pointer down bows the plate (`u_vib`, the sand hops and the lines blur until release); a tap on the plate steps
 *  to the next mode; the turned metal's highlight leans toward the pointer (`u_lamp`). One rAF that runs only while
 *  one of those is still changing: a plate at rest sets no uniform, and the shader (drawn on demand) draws nothing.
 *  Section plates settle once as they scroll in. Calm: the figure is simply there. Everything is undone on unmount. */
export function useChladniMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const hero = el?.querySelector<HTMLElement>("#top"), plate = el?.querySelector<HTMLElement>("#ch-plate");
    if (!el || !hero || !plate) return;
    const ticks = Array.from(el.querySelectorAll<HTMLElement>(".ch-dial i")), read = el.querySelector<HTMLElement>(".ch-read-v");
    const offs: (() => void)[] = [];
    const on = (t: EventTarget, ev: string, fn: (e: Event) => void, o?: AddEventListenerOptions) => { t.addEventListener(ev, fn, o); offs.push(() => t.removeEventListener(ev, fn, o)); };

    let mi = START, prev: Vec3 = [0, 0, 0]; // the mode the sand is leaving; sign 0 = none, so the first figure draws itself from scattered sand
    let settle = 0, vib = 0, hop = 0, bowing = false;
    let lamp: [number, number] = [...LAMP], lampTo: [number, number] = [...LAMP];
    let raf = 0, last = 0, seen = true, pend = START, dwell = 0;

    /** The dial and the readout under the plate follow the mode. */
    const show = () => {
      ticks.forEach((t, i) => t.toggleAttribute("data-on", i === mi));
      if (read) read.textContent = readout(MODES[mi]);
    };
    /** Hands the plate's whole state to the shader. */
    const push = () => {
      setUniform("u_mode", vec(mi)); setUniform("u_prev", prev);
      setUniform("u_settle", settle); setUniform("u_vib", vib); setUniform("u_hop", hop); setUniform("u_lamp", [lamp[0], lamp[1]]);
    };
    /** Calm: the figure at rest under the bench lamp, nothing pending. */
    const still = () => {
      cancelAnimationFrame(raf); raf = 0; last = 0; clearTimeout(dwell);
      bowing = false; el.removeAttribute("data-bow");
      prev = [0, 0, 0]; settle = 1; vib = 0; lamp = [...LAMP]; lampTo = [...LAMP];
      el.removeAttribute("data-ch-armed");
      push();
    };

    /** One frame of the plate: sand settling (or held loose by the bow), the bow's energy, the lamp easing over. */
    const tick = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const target = bowing ? BOWED : 1;
      settle = settle < target ? Math.min(target, settle + dt / SETTLE_S) : Math.max(target, settle - dt * 1.2);
      // at rest the sand forgets the mode it came from, so bowing it later scatters it loose, not back toward that figure
      if (settle === 1 && prev[2] !== 0) { prev = [0, 0, 0]; setUniform("u_prev", prev); }
      vib += ((bowing ? 1 : 0) - vib) * (1 - Math.exp(-dt * (bowing ? 3 : 1.6)));
      if (!bowing && vib < 0.004) vib = 0;
      const k = 1 - Math.exp(-dt * 5);
      lamp = [lamp[0] + (lampTo[0] - lamp[0]) * k, lamp[1] + (lampTo[1] - lamp[1]) * k];
      const lit = Math.hypot(lampTo[0] - lamp[0], lampTo[1] - lamp[1]) < 0.002;
      if (lit) lamp = [...lampTo];
      const moving = settle !== target || vib > 0;
      if (moving) hop = (hop + 1.618034) % 9; // small on purpose: the shader hashes it in 32-bit floats
      setUniform("u_settle", settle); setUniform("u_vib", vib); setUniform("u_hop", hop); setUniform("u_lamp", [lamp[0], lamp[1]]);
      if ((moving || !lit) && seen) raf = requestAnimationFrame(tick);
      else last = 0;
    };
    /** Starts the frame loop if something changed and the plate can be seen. */
    const wake = () => { if (!raf && seen && !calm()) raf = requestAnimationFrame(tick); };

    /** Rings the plate in mode `i`. Settled sand is thrown and finds the new lines; sand already in the air (a second
     *  change inside the first second) just heads for the newer ones, so nothing jumps. */
    const setMode = (i: number) => {
      const n = MODES.length, next = ((i % n) + n) % n;
      if (next === mi) return;
      if (calm()) { mi = next; show(); return still(); }
      if (settle >= 0.5) { prev = vec(mi); settle = 0; }
      mi = next;
      show();
      setUniform("u_prev", prev); setUniform("u_mode", vec(mi)); setUniform("u_settle", settle);
      wake();
    };

    /** True for a press that belongs to a link, a button or a field, not to the plate. */
    const interactive = (t: EventTarget | null) => !!(t as Element | null)?.closest?.("a, button, input, textarea, select");
    let down: { x: number; y: number; t: number } | null = null;
    on(hero, "pointermove", (ev) => {
      const e = ev as PointerEvent;
      if (calm()) return;
      const p = plate.getBoundingClientRect();
      if (p.width) lampTo = [(e.clientX - p.left) / p.width - 0.5, 0.5 - (e.clientY - p.top) / p.height];
      if (e.pointerType !== "touch") {
        const h = hero.getBoundingClientRect();
        const stop = tune(mi, (e.clientX - h.left - h.width * 0.04) / (h.width * 0.92), MODES.length);
        if (stop !== pend) { pend = stop; clearTimeout(dwell); if (stop !== mi) dwell = window.setTimeout(() => setMode(pend), DWELL_MS); }
      }
      wake();
    }, { passive: true });
    on(hero, "pointerleave", () => { clearTimeout(dwell); pend = mi; lampTo = [...LAMP]; wake(); });
    on(hero, "pointerdown", (ev) => {
      const e = ev as PointerEvent;
      if (calm() || interactive(e.target)) return;
      if (e.pointerType === "touch") { down = { x: e.clientX, y: e.clientY, t: e.timeStamp }; return; }
      if (e.button !== 0) return;
      bowing = true; el.setAttribute("data-bow", "");
      wake();
    });
    /** The pointer came up (or was cancelled): the bow lifts, and a quick tap on the plate steps the mode. */
    const release = (ev: Event) => {
      const e = ev as PointerEvent, d = down;
      down = null;
      if (bowing) { bowing = false; el.removeAttribute("data-bow"); wake(); }
      // a touch that neither moved nor lingered, on the plate: step to the next mode (a scroll through the hero does not)
      if (!d || ev.type !== "pointerup" || e.timeStamp - d.t > 400 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
      const p = plate.getBoundingClientRect();
      if (e.clientX >= p.left && e.clientX <= p.right && e.clientY >= p.top && e.clientY <= p.bottom) setMode(mi + 1);
    };
    on(window, "pointerup", release);
    on(window, "pointercancel", release);

    // the plate only plays while it is on screen; a transition cut short by scrolling away finishes on the way back
    const io = new IntersectionObserver(([en]) => { seen = !!en?.isIntersecting; wake(); });
    io.observe(plate);
    // section plates: their sand settles once, when the section arrives (armed only when motion is allowed)
    const arrive = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = ""; arrive.unobserve(e.target); }
    }), { rootMargin: "0px 0px -12% 0px" });
    el.querySelectorAll(".ch-orn").forEach((o) => arrive.observe(o));

    /** Performance mode or reduced motion toggled: settle everything at once, or let the plate play again. */
    const mood = () => { if (calm()) still(); else el.setAttribute("data-ch-armed", ""); };
    const mo = new MutationObserver(mood);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", mood);

    show();
    if (calm()) still();
    else { el.setAttribute("data-ch-armed", ""); push(); wake(); } // the first figure draws itself

    return () => {
      offs.forEach((f) => f());
      cancelAnimationFrame(raf); clearTimeout(dwell);
      io.disconnect(); arrive.disconnect(); mo.disconnect(); mq.removeEventListener("change", mood);
      el.removeAttribute("data-ch-armed"); el.removeAttribute("data-bow");
    };
  }, [root, setUniform]);
}

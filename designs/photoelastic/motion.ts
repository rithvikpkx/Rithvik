"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { PHOTO, VIEW } from "@/components/site/tether/geometry";
import { DISC_R, REST_ANGLE, centreOrder, loadStep, readout, turnTo } from "./optics";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
/** Things a press on the hero should leave alone: they have their own job. */
const OWN = "a, button, input, textarea, select, label, [data-edit], .pt-node, .cl-node";
const REST_LAMP: [number, number] = [0.6, -0.8]; // up and to the right, the light box's lamp when nobody is near
const PRESSED = 2.05, STILL = 1.3; // the load while pressed, and the designed still's load (more fringes than at rest)

/** Photoelastic's polariscope: the disc is placed on the real portrait (`u_disc`, plus CSS twins for the no-WebGL
 *  fallback), the pointer turns the jaws and leans the light (`u_ax`, `u_lamp`), a press on the hero loads the disc
 *  on an under-damped spring (`u_load`), and the calibration strip's marker and readout follow the centre's fringe
 *  order. One rAF runs only while something is still settling; calm visitors get one loaded still. Undone on unmount. */
export function usePhotoelasticMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const hero = el?.querySelector<HTMLElement>("#top"), host = el?.querySelector<HTMLElement>("#pe-field"), layer = el?.querySelector<HTMLElement>(".pe-hero");
    const fig = hero?.querySelector<HTMLElement>(".pt");
    if (!el || !hero || !host || !layer || !fig) return;
    const mark = layer.querySelector<HTMLElement>(".pe-cal-i"), read = layer.querySelector<HTMLElement>(".pe-cal-r");

    let ang = REST_ANGLE, angT = REST_ANGLE, P = 1, Pv = 0, held = false;
    let lamp: [number, number] = [...REST_LAMP], lampT: [number, number] = [...REST_LAMP];
    let disc: [number, number, number] = [0, 0, 0], raf = 0, last = 0, lastRead = 0, mRaf = 0, tries = 0;

    /** Sends the current state to the shader; false while the canvas is not mounted yet (or there is no WebGL). */
    const push = () => setUniform("u_disc", disc)
      && setUniform("u_ax", [Math.cos(ang), Math.sin(ang)]) && setUniform("u_lamp", lamp)
      && setUniform("u_load", P) && setUniform("u_reach", innerWidth < 860 ? 1.32 : 1.6); // a phone's copy sits above the disc

    /** The strip's marker sits on the centre's fringe order (0..4); the readout prints order, load and angle. */
    const show = () => {
      mark?.style.setProperty("--n", Math.min(1, centreOrder(P) / 4).toFixed(4));
      if (read) read.textContent = readout(P, ang);
    };

    /** Puts the disc on the portrait: its centre on the photo's, its radius DISC_R of the figure's 400 units. */
    const measure = () => {
      mRaf = 0;
      const h = host.getBoundingClientRect(), f = fig.getBoundingClientRect();
      if (!f.width || !h.width) return;
      const s = f.width / VIEW.w;
      disc = [f.left - h.left + PHOTO.cx * s, f.top - h.top + PHOTO.cy * s, DISC_R * s];
      layer.style.setProperty("--pe-cx", `${disc[0].toFixed(1)}px`);
      layer.style.setProperty("--pe-cy", `${disc[1].toFixed(1)}px`);
      layer.style.setProperty("--pe-r", `${disc[2].toFixed(1)}px`);
      if (!push() && tries++ < 60) mRaf = requestAnimationFrame(measure); // the canvas mounts a beat after this effect
    };

    /** One settling step: the jaws ease round (modulo π), the light leans, the load springs; stops once still. */
    const tick = (now: number) => {
      raf = 0;
      if (calm()) { ang = REST_ANGLE; P = STILL; Pv = 0; lamp = [...REST_LAMP]; push(); show(); last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      ang = turnTo(ang, angT, dt);
      const k = 1 - Math.exp(-dt * 6);
      lamp = [lamp[0] + (lampT[0] - lamp[0]) * k, lamp[1] + (lampT[1] - lamp[1]) * k];
      const tgt = held ? PRESSED : 1;
      [P, Pv] = loadStep(P, Pv, tgt, dt);
      let d = angT - ang; d -= Math.PI * Math.round(d / Math.PI);
      const moving = Math.abs(d) > 1e-3 || Math.abs(tgt - P) > 1e-3 || Math.abs(Pv) > 1e-3 || Math.hypot(lampT[0] - lamp[0], lampT[1] - lamp[1]) > 1e-3;
      if (!moving) { ang = angT; P = tgt; Pv = 0; lamp = [...lampT]; }
      push();
      if (now - lastRead > 120 || !moving) { lastRead = now; show(); } // a readout a few times a second, not every frame
      if (moving) raf = requestAnimationFrame(tick); else last = 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

    /** Aims the jaws and the light at a viewport point. */
    const aim = (x: number, y: number) => {
      const h = host.getBoundingClientRect(), dx = x - h.left - disc[0], dy = y - h.top - disc[1], d = Math.hypot(dx, dy) || 1;
      angT = Math.atan2(dy, dx);
      lampT = [dx / d, dy / d];
      kick();
    };
    const move = (e: PointerEvent) => { if (calm() || !disc[2]) return; if (e.pointerType !== "touch" || held) aim(e.clientX, e.clientY); };
    const leave = () => { held = false; hero.removeAttribute("data-pe-held"); angT = REST_ANGLE; lampT = [...REST_LAMP]; kick(); };
    const down = (e: PointerEvent) => {
      if (calm() || e.button !== 0 || (e.target as Element | null)?.closest?.(OWN)) return;
      held = true; hero.setAttribute("data-pe-held", "");
      aim(e.clientX, e.clientY);
    };
    const up = () => { if (!held) return; held = false; hero.removeAttribute("data-pe-held"); kick(); };

    measure();
    show();
    if (calm()) kick(); // the designed still: a loaded disc
    const ro = new ResizeObserver(() => { if (!mRaf) mRaf = requestAnimationFrame(measure); });
    ro.observe(hero); ro.observe(fig);
    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerdown", down);
    hero.addEventListener("pointerleave", leave);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    // reduced motion / performance mode toggled while here: settle into (or out of) the still at once
    const mo = new MutationObserver(kick);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      cancelAnimationFrame(raf); cancelAnimationFrame(mRaf); ro.disconnect(); mo.disconnect();
      hero.removeEventListener("pointermove", move); hero.removeEventListener("pointerdown", down); hero.removeEventListener("pointerleave", leave);
      removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      hero.removeAttribute("data-pe-held");
    };
  }, [root, setUniform]);
}

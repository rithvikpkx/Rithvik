"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { easeLamp, introLamp, keepBox, lampHeight, lightDir, panel, reliefDepth, restLamp, type Vec3 } from "./lamp";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
/** Things a press on the hero leaves alone: they have their own job. */
const OWN = "a, button, input, textarea, select, label, [data-edit], .pt-node, .cl-node, .kn";
const FOLLOW = 7, RETURN = 2.2, SWEEP = 1.6; // easing rates (1/s): after the pointer, back to rest, the first-view sweep
const RAKE = 0.42; // the lamp's height while pressed, as a share of its normal height: it drops to grazing

/** White Relief's lamp: measures the panel, the portrait's medallion and the copy's keep-out box for the shader,
 *  then moves the lamp. On first view it sweeps in low from the right so the carving rises out of the plaster; after
 *  that it follows a fine pointer over the hero (a tap places it on touch), a press lowers it to grazing so every
 *  leaf throws a long shadow, and it drifts back to rest when the pointer leaves. The direction toward it is written
 *  to the name (`--wr-lx/--wr-ly`) so the lettering's relief agrees with the wall. One rAF runs only while the lamp
 *  travels; the shader draws on demand, so a resting hero costs nothing. Calm: the lamp at rest, one still. */
export function useWhiteReliefMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current, hero = el?.querySelector<HTMLElement>("#top"), host = el?.querySelector<HTMLElement>("#wr-relief");
    if (!el || !hero || !host) return;
    const copy = hero.querySelector<HTMLElement>(".ly-hero-copy"), name = hero.querySelector<HTMLElement>(".ly-name");
    const head = el.querySelector<HTMLElement>(".ly-head");

    let W = 1, H = 1, base = 200, lamp: Vec3 = [0, 0, 200], goal: Vec3 = [0, 0, 200];
    let raf = 0, mRaf = 0, last = 0, rate = RETURN, tries = 0, measured = false, intro = true, held = false, near = false, alive = true;
    let nameAt: [number, number] = [0, 0];
    const timers: number[] = [];

    /** Sends the lamp; false while the canvas is not mounted yet (or there is no WebGL). */
    const pushLamp = () => setUniform("u_light", lamp);

    /** Points the name's relief at the lamp (a direction, so it only changes as the lamp swings round). */
    const shadeName = () => {
      if (!name) return;
      const [x, y] = lightDir(nameAt[0], nameAt[1], lamp);
      name.style.setProperty("--wr-lx", x.toFixed(3));
      name.style.setProperty("--wr-ly", y.toFixed(3));
    };

    /** Measures the hero and sends the layout: the panel, the medallion on the real photo, the copy's keep-out box. */
    const measure = () => {
      mRaf = 0;
      if (!alive) return;
      const h = host.getBoundingClientRect(), photo = hero.querySelector<HTMLElement>(".pt-photo")?.getBoundingClientRect();
      if (!h.width || !h.height) return;
      W = h.width; H = h.height; base = lampHeight(W, H);
      const ok = setUniform("u_frame", panel(W, H, head?.offsetHeight ?? 64)) && setUniform("u_a", reliefDepth(W, H));
      if (!ok) { if (tries++ < 90) mRaf = requestAnimationFrame(measure); return; } // the canvas mounts a beat after this effect
      if (photo?.width) setUniform("u_med", [photo.left - h.left + photo.width / 2, photo.top - h.top + photo.height / 2, photo.width / 2]);
      if (copy) setUniform("u_keep", keepBox(copy.getBoundingClientRect(), h, 10));
      if (name) { const r = name.getBoundingClientRect(); nameAt = [r.left - h.left + r.width / 2, r.top - h.top + r.height / 2]; }
      if (!measured || calm()) { goal = restLamp(W, H); lamp = [...goal]; }
      measured = true;
      goal[2] = base * (held ? RAKE : 1);
      pushLamp(); shadeName();
      if (calm()) return;
      if (intro && near) startIntro();
    };

    /** One travel step; stops once the lamp has arrived. */
    const tick = (now: number) => {
      raf = 0;
      if (calm()) { lamp = restLamp(W, H); goal = [...lamp]; pushLamp(); shadeName(); last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      let moving: boolean;
      [lamp, moving] = easeLamp(lamp, goal, dt, rate);
      pushLamp(); shadeName();
      if (moving && !document.hidden) raf = requestAnimationFrame(tick); else last = 0;
    };
    const kick = () => { if (!raf && measured) raf = requestAnimationFrame(tick); };

    /** The first-view sweep: the lamp comes in low from the right and climbs to rest. */
    const startIntro = () => {
      if (!alive || !intro || calm()) return;
      intro = false;
      lamp = introLamp(W, H); goal = restLamp(W, H); rate = SWEEP;
      pushLamp(); kick();
    };

    /** The pointer in the hero's CSS px. */
    const at = (e: PointerEvent): [number, number] => { const h = host.getBoundingClientRect(); return [e.clientX - h.left, e.clientY - h.top]; };
    const move = (e: PointerEvent) => {
      if (calm() || !measured || (e.pointerType === "touch" && !held)) return;
      const [x, y] = at(e);
      goal = [x, y, base * (held ? RAKE : 1)]; rate = FOLLOW; kick();
    };
    const leave = (e: PointerEvent) => {
      if (calm() || !measured || e.pointerType === "touch") return; // a tap leaves the lamp where it put it
      held = false; goal = restLamp(W, H); rate = RETURN; kick();
    };
    const down = (e: PointerEvent) => {
      if (calm() || !measured || e.button !== 0 || (e.target as Element | null)?.closest?.(OWN)) return;
      const [x, y] = at(e);
      held = e.pointerType !== "touch"; // on touch a tap only places the lamp: the finger is about to scroll
      goal = [x, y, base * (held ? RAKE : 1)]; rate = FOLLOW; kick();
    };
    const up = () => { if (!held) return; held = false; goal[2] = base; rate = RETURN; kick(); };

    // the sweep plays the first time the hero is on screen (it usually is, on load)
    const io = new IntersectionObserver(([en]) => {
      near = !!en?.isIntersecting;
      if (near && intro && measured) timers.push(window.setTimeout(startIntro, 250));
    });
    io.observe(hero);
    const ro = new ResizeObserver(() => { if (!mRaf) mRaf = requestAnimationFrame(measure); });
    ro.observe(hero);
    if (copy) ro.observe(copy);
    // the portrait and the copy rise in (layout.css / tether.css): measure again once they have landed
    timers.push(window.setTimeout(() => { if (!mRaf) mRaf = requestAnimationFrame(measure); }, 900));
    document.fonts?.ready.then(() => { if (!mRaf) mRaf = requestAnimationFrame(measure); });
    measure();
    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerdown", down);
    hero.addEventListener("pointerleave", leave);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    // performance mode or reduced motion toggled while here: settle into (or out of) the still at once
    const mo = new MutationObserver(() => { if (calm()) intro = false; kick(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const vis = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", vis);

    return () => {
      alive = false;
      cancelAnimationFrame(raf); cancelAnimationFrame(mRaf); timers.forEach(clearTimeout);
      io.disconnect(); ro.disconnect(); mo.disconnect();
      hero.removeEventListener("pointermove", move); hero.removeEventListener("pointerdown", down); hero.removeEventListener("pointerleave", leave);
      removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      document.removeEventListener("visibilitychange", vis);
      name?.style.removeProperty("--wr-lx"); name?.style.removeProperty("--wr-ly");
    };
  }, [root, setUniform]);
}

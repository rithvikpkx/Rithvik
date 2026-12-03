"use client";
import { useEffect, type RefObject } from "react";
import { approach, bend, comb, pitch, progress } from "./lens";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
const SPEED = 0.35; // px/ms of scroll that sets the lenses at full strength
const HOLD = 140; // ms after the last scroll event that still counts as moving

type Sec = { el: HTMLElement; lens: HTMLElement | null; on: boolean };

/** Photoelastic's section transition, the Lenticular sheet: while the page is moving, a section coming into view is
 *  seen through a sheet of lenses. It shows in lens-width slats (one clip-path polygon) that widen in a sweep across
 *  the page as its top rises, a ridge sheen slides inside each lens and the section leans a few degrees, like a
 *  postcard tilted between two pictures. Its strength follows the scroll speed and falls to nothing a few tenths of a
 *  second after the page stops, so at rest no section is ever clipped, tilted or tinted: a reader who stops halfway
 *  through a boundary sees both sections whole. It position-tracks only while scrolling (one rAF, reads then writes);
 *  html.lite and reduced motion switch it off entirely. Everything it sets is removed on unmount. This is a JS effect
 *  rather than a scroll-driven CSS animation because a position-only timeline would leave a section that rests
 *  half-entered still interlaced. */
export function useLenticular(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const secs: Sec[] = Array.from(el.querySelectorAll<HTMLElement>(".stage > .pe-sec")).map((s) => ({ el: s, lens: s.querySelector<HTMLElement>(":scope > .pe-lens"), on: false }));
    let e = 0, v = 0, dir = 1, lastY = scrollY, lastT = performance.now(), lastScroll = -1e9, raf = 0, prev = 0;

    /** Puts a section back exactly as the layout left it. */
    const clear = (s: Sec) => {
      if (!s.on) return;
      s.on = false;
      s.el.style.removeProperty("clip-path"); s.el.style.removeProperty("transform"); s.el.style.removeProperty("transform-origin");
      s.el.removeAttribute("data-pe-lens");
      s.lens?.removeAttribute("style");
    };

    /** One frame: strength from the scroll speed, then every section's place read before any style is written. */
    const tick = (now: number) => {
      raf = 0;
      if (calm()) { secs.forEach(clear); e = 0; prev = 0; return; }
      const dt = prev ? Math.min(0.05, (now - prev) / 1000) : 1 / 60;
      prev = now;
      const target = now - lastScroll < HOLD ? Math.min(1, Math.abs(v) / SPEED) : 0;
      e = approach(e, target, dt);
      const vh = innerHeight;
      // reads first (layout boxes, unaffected by the transforms written below), then writes: no layout thrash
      const geo = secs.map((s) => ({ top: s.el.getBoundingClientRect().top, w: s.el.offsetWidth, h: s.el.offsetHeight }));
      secs.forEach((s, i) => {
        const g = geo[i], p = progress(g.top, vh);
        if (e < 0.01 || p <= 0 || p >= 1) { clear(s); return; }
        const P = pitch(g.w), poly = comb(g.w, g.h, P, p, e), b = bend(p, e);
        s.on = true;
        s.el.setAttribute("data-pe-lens", "");
        s.el.style.clipPath = poly ? `polygon(${poly})` : "";
        s.el.style.transformOrigin = "50% 0"; // lean about the boundary, so the section's top edge stays put
        s.el.style.transform = `perspective(1400px) rotateY(${(b * 2.6 * dir).toFixed(2)}deg) rotateX(${(b * 0.8).toFixed(2)}deg) translateX(${(dir * (1 - p) * 8 * e).toFixed(2)}px)`;
        // the sheen's knobs go on the overlay itself, so the section's subtree is not restyled every frame
        s.lens?.setAttribute("style", `--pe-P:${P.toFixed(2)}px;--pe-rid:${(0.15 + 0.7 * b).toFixed(3)};--pe-off:${(p * P * 2.6).toFixed(2)}px;--pe-gl:${(100 - p * 100).toFixed(1)}%`);
      });
      if (e > 0 || target > 0) raf = requestAnimationFrame(tick);
      else { prev = 0; secs.forEach(clear); }
    };

    /** Scroll: a smoothed speed (px/ms) and direction, and a frame if none is queued. */
    const onScroll = () => {
      const now = performance.now(), dt = Math.min(100, Math.max(8, now - lastT)), dy = scrollY - lastY;
      lastY = scrollY; lastT = now;
      if (calm()) return;
      v = v * 0.6 + (dy / dt) * 0.4;
      if (dy) dir = dy > 0 ? 1 : -1;
      lastScroll = now;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    addEventListener("scroll", onScroll, { passive: true });

    return () => { removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); secs.forEach(clear); };
  }, [root]);
}

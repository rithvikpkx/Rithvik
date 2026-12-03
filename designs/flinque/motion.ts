"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { CAMS, RECUT_MS, dialOf, lampAngle, lampVars, reserve, restLamp, roseAt, secondsTurn, union, type Box, type Cam } from "./dial";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** A press on one of these is its own action, never a re-cut. */
const CONTROLS = "a, button, input, textarea, select, summary, [role='button']";
const PAD = 18; // CSS px of thicker enamel around the copy's own ink
const EASE = 7.5; // per second: how quickly the lamp follows the hand

/** Flinqué's one effect, on the hero. It measures where the dial belongs (the portrait figure), where the copy really
 *  sits (the text reserve, so the fade follows the layout at any width) and hands both to the shader; eases the lamp
 *  after the pointer and back to its rest when the pointer leaves, mirroring it into CSS (`--fq-lx/-ly/-la`) for the
 *  applied letters and bezels (with no pointer on the dial, scrolling swings it instead); re-cuts the rosette with the
 *  next cam on a press; and steps the seconds marker once a second while the hero is on screen. One rAF, alive only while the lamp or a cut is moving (the shader draws on
 *  demand, so a still dial costs nothing). Calm: the lamp hangs at rest, a press swaps the cam at once, the marker
 *  stops. Everything is undone on unmount. */
export function useFlinqueMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const hero = el?.querySelector<HTMLElement>("#top"), host = el?.querySelector<HTMLElement>("#fq-dial");
    if (!el || !hero || !host) return;
    const figure = hero.querySelector<HTMLElement>(".ly-hero-pt .pt") ?? hero.querySelector<HTMLElement>(".ly-hero-pt");
    const hand = hero.querySelector<HTMLElement>(".fq-hand"), print = hero.querySelector<HTMLElement>(".fq-print-n");
    const range = document.createRange();

    let W = 1, H = 1, ready = false;
    let dial: [number, number, number] = [0, 0, 0];
    let lamp: [number, number] = [0, 0], target: [number, number] = [0, 0], held = false; // held: the pointer has the lamp
    let cam = 0, from: Cam = CAMS[0], morph = 1, t0 = 0;
    let raf = 0, last = 0, seen = true; // seen: the hero is on screen

    /** Hands the lamp and the cam to the shader and mirrors the lamp into the hero's CSS. */
    const push = () => {
      setUniform("u_lamp", lamp);
      setUniform("u_rose", roseAt(from, CAMS[cam], morph, W));
      const [lx, ly] = lampVars(lamp[0], lamp[1], W, H);
      hero.style.setProperty("--fq-lx", lx.toFixed(3));
      hero.style.setProperty("--fq-ly", ly.toFixed(3));
      hero.style.setProperty("--fq-la", `${lampAngle(lamp[0], lamp[1], dial[0], dial[1]).toFixed(1)}deg`);
    };
    /** One eased step of the lamp and of a running cut; keeps going only while either still moves. */
    const tick = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60, k = 1 - Math.exp(-dt * EASE);
      last = now;
      lamp = [lamp[0] + (target[0] - lamp[0]) * k, lamp[1] + (target[1] - lamp[1]) * k];
      let busy = Math.abs(target[0] - lamp[0]) + Math.abs(target[1] - lamp[1]) > 0.4;
      if (!busy) lamp = [target[0], target[1]];
      if (morph < 1) {
        const m = Math.min(1, (now - t0) / RECUT_MS);
        if (morph < 0.5 && m >= 0.5 && print) print.textContent = String(CAMS[cam][0]); // the print changes while the cut is flat
        morph = m; busy = busy || m < 1;
      }
      push();
      if (busy) raf = requestAnimationFrame(tick); else last = 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

    /** Where the lamp hangs right now: its rest place, swung across as the hero scrolls away (never when calm). */
    const rest = (): [number, number] => restLamp(dial[0], dial[1], dial[2], calm() ? 0 : -host.getBoundingClientRect().top / Math.max(1, H));

    /** Reads the layout: the hero's size, the dial's place on the portrait and the box around the copy's real ink. */
    const measure = () => {
      const h = host.getBoundingClientRect();
      if (h.width < 2 || h.height < 2) return;
      W = h.width; H = h.height;
      if (figure) dial = dialOf(figure.getBoundingClientRect(), h);
      // the name by its letter cells (the heading itself is a full-width block), the lines by their text, the pill as a box
      const cells = hero.querySelectorAll<HTMLElement>(".ly-name .kn-l");
      const ink: Box[] = Array.from(cells.length ? cells : hero.querySelectorAll<HTMLElement>(".ly-name .kn-part"), (c) => c.getBoundingClientRect());
      hero.querySelectorAll<HTMLElement>(".ly-status, .ly-line").forEach((p) => { range.selectNodeContents(p); ink.push(range.getBoundingClientRect()); });
      const pill = hero.querySelector<HTMLElement>(".ly-recruit");
      if (pill) ink.push(pill.getBoundingClientRect());
      setUniform("u_dial", dial);
      setUniform("u_text", reserve(union(ink), h, PAD));
      // the same centre for the CSS dial that stands in when WebGL is missing
      hero.style.setProperty("--fq-cx", `${dial[0].toFixed(1)}px`);
      hero.style.setProperty("--fq-cy", `${dial[1].toFixed(1)}px`);
      if (!held) target = rest();
      if (!ready || calm()) lamp = [target[0], target[1]]; // first layout and calm: the lamp is simply there
      ready = true;
      push();
      if (!calm()) kick();
    };

    const aim = (e: PointerEvent) => {
      if (calm() || !ready) return;
      const h = host.getBoundingClientRect();
      target = [e.clientX - h.left, e.clientY - h.top]; held = true;
      kick();
    };
    const release = () => {
      held = false; target = rest();
      if (calm()) { lamp = [target[0], target[1]]; push(); } else kick();
    };
    /** With no pointer on the dial, scrolling swings the lamp, so the sunray turns on a phone too. */
    const swing = () => { if (held || !seen || !ready || calm()) return; target = rest(); kick(); };
    /** A press on the dial fits the next cam; ignored while a cut is running or when it lands on a control. */
    const recut = (e: MouseEvent) => {
      if (!ready || morph < 1 || (e.target as Element | null)?.closest?.(CONTROLS)) return;
      from = CAMS[cam]; cam = (cam + 1) % CAMS.length;
      if (calm()) { if (print) print.textContent = String(CAMS[cam][0]); push(); return; } // no animation: the new cut is simply there
      morph = 0; t0 = performance.now();
      kick();
    };

    // the seconds marker: one step a second (a CSS transition gives it the tick), only while the hero is on screen
    let base = 0, timer: ReturnType<typeof setInterval> | undefined;
    const second = () => {
      if (!hand) return;
      const now = Date.now(), first = !base;
      if (first) { base = Math.floor(now / 1000) - new Date(now).getSeconds(); hand.style.transition = "none"; } // placed, not swung in from twelve
      hand.style.transform = `rotate(${secondsTurn(now, base)}deg)`;
      if (first) { void hand.offsetWidth; hand.style.removeProperty("transition"); } // flush, so the next step ticks
    };
    const clock = () => {
      const run = seen && !document.hidden && !calm();
      if (run && !timer) { second(); timer = setInterval(second, 1000); }
      else if (!run && timer) { clearInterval(timer); timer = undefined; }
    };
    /** Calm switched on or off (`html.lite`, reduced motion): settle everything, or let it move again. */
    const mode = () => {
      if (calm()) { cancelAnimationFrame(raf); raf = 0; last = 0; morph = 1; held = false; if (print) print.textContent = String(CAMS[cam][0]); }
      measure(); clock();
    };

    measure(); second(); clock();
    const ro = new ResizeObserver(measure);
    [hero, figure, hero.querySelector<HTMLElement>(".ly-hero-copy")].forEach((n) => n && ro.observe(n));
    const io = new IntersectionObserver(([en]) => { seen = !!en?.isIntersecting; clock(); });
    io.observe(hero);
    const mo = new MutationObserver(mode);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", mode);
    document.addEventListener("visibilitychange", clock);
    addEventListener("scroll", swing, { passive: true });
    hero.addEventListener("pointermove", aim, { passive: true });
    hero.addEventListener("pointerdown", aim, { passive: true });
    hero.addEventListener("pointerleave", release);
    hero.addEventListener("pointercancel", release);
    hero.addEventListener("click", recut);
    let alive = true;
    document.fonts?.ready.then(() => { if (alive) measure(); }); // the name's real width arrives with its face
    const late = setTimeout(measure, 1200); // and once more after the hero's entrance has settled

    return () => {
      alive = false;
      cancelAnimationFrame(raf); clearInterval(timer); clearTimeout(late);
      ro.disconnect(); io.disconnect(); mo.disconnect();
      mq.removeEventListener("change", mode);
      document.removeEventListener("visibilitychange", clock);
      removeEventListener("scroll", swing);
      hero.removeEventListener("pointermove", aim); hero.removeEventListener("pointerdown", aim);
      hero.removeEventListener("pointerleave", release); hero.removeEventListener("pointercancel", release);
      hero.removeEventListener("click", recut);
      for (const v of ["--fq-lx", "--fq-ly", "--fq-la", "--fq-cx", "--fq-cy"]) hero.style.removeProperty(v);
      if (hand) { hand.style.removeProperty("transform"); hand.style.removeProperty("transition"); }
    };
  }, [root, setUniform]);
}

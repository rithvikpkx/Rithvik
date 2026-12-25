"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { buildBoard, type Built } from "./board";
import { mountDolly } from "./dolly";
import { boardScroll, camera, progress, sstep, vanish, zoom } from "./depth";
import { nearestRoute, padLit, planBoard, type Board, type BoardInput } from "./routes";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
/** Things a click on the hero should leave alone: they have their own job. */
const OWN = "a, button, input, textarea, select, label, summary, [data-edit], .pt-node, .cl-node";
/** Floating chrome: a click there is not a click on the board. */
const CHROME = ".agent, .win, .sheet, .toast, .theme-dial-aside, .lite-toggle";
const REST: [number, number] = [0.3, 0.22]; // where the lamp hangs when nobody holds it, as shares of the screen
const LENS_REST = 0.5, LENS_PAGE = 0.7; // the lens's pull at rest and over the page below the hero; on the hero it is 1
const RING_LIFE = 1.7; // seconds a ring travels before it has faded out
const PAD_X = 14.5; // a nav pad's centre from its link's left edge (devboard.css draws it there)
const BEAT_FOR = 8000; // ms the board keeps ticking over after the pointer last moved on the hero

/** Dev Board's mount(): one lamp, eased toward the pointer, that the shader (`u_lamp`, `u_lens`), the hero's SVG
 *  gradients and the nav pads' `--lit` all share; rings from every click (`u_ring`); the hero's board, laid out for
 *  the measured hero and redrawn on resize, with light pulses down its routes (a nav pad hovered, a click near a
 *  route, the chip pressed, RST); the board travelling with the page (`u_sy`); and the Dolly between the hero and
 *  the first section (`u_zoom`, `u_vp`, and the stage's DOM planes). One rAF runs only while the lamp, the lens or a
 *  ring is still moving, one more per scroll event; at rest nothing runs. Calm visitors get one still. Everything
 *  is undone on unmount. */
export function useDevBoardMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const hero = el?.querySelector<HTMLElement>("#top"), layer = el?.querySelector<HTMLElement>(".db-hero"), svg = el?.querySelector<SVGSVGElement>(".db-board");
    const fig = hero?.querySelector<HTMLElement>(".pt"), head = el?.querySelector<HTMLElement>(".ly-head");
    if (!el || !hero || !layer || !svg || !fig || !head) return;
    const links = Array.from(head.querySelectorAll<HTMLElement>(".ly-nav a"));
    const passage = el.querySelector<HTMLElement>(".db-dolly"), stage = passage?.querySelector<HTMLElement>(".db-dolly-stage") ?? null;
    const fine = matchMedia("(hover: hover) and (pointer: fine)"), mq = matchMedia("(prefers-reduced-motion: reduce)");
    const dolly = stage ? mountDolly(stage, () => fine.matches && innerWidth > 860) : null;

    /** The lens's pull with nobody holding the lamp. A touch screen has no pointer to carry it, and a well fixed to
     *  the glass while the page scrolls under it reads as a flaw, so there the grid lies flat. */
    const restLens = () => (fine.matches ? LENS_REST : 0);
    let lx = innerWidth * REST[0], ly = innerHeight * REST[1], tx = lx, ty = ly, lens = restLens(), lensT = lens;
    let raf = 0, sRaf = 0, mRaf = 0, wRaf = 0, last = 0, tries = 0;
    let plan: Board | null = null, built: Built | null = null, heroX = 0, heroY = 0, headY = 32, heroSeen = true;
    let padX: number[] = [], drawn = "", dead = false;
    const lit: string[] = [];
    let dTop = 0, travel = 0, prog = 0, dollySeen = false, vp: [number, number] = [0, 0];
    const rings = new Float32Array(16), born = [0, 0, 0, 0], amp = [0, 0, 0, 0]; // the runtime keeps `rings`: refilled in place
    let ringAt = 0, ringsLive = false, lastHero = 0, beat = 0;
    let tap: { id: number; x: number; y: number } | null = null;
    const timers = new Set<number>(), sent: Record<string, number> = {};

    /** Runs `fn` after `ms`; every pending timer is tracked so a reboot and the unmount can drop them. */
    const later = (fn: () => void, ms: number) => { const id = window.setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
    /** Cancels every pending timer. */
    const dropTimers = () => { timers.forEach((id) => clearTimeout(id)); timers.clear(); };

    /** Moves the hero's gold and copper gradients under the lamp. The lamp hangs over the screen, so its place on the
     *  hero follows the scroll; calm, it stays where it hangs over the top of the page. */
    const heroLight = () => built?.light(lx - heroX, ly + (calm() ? 0 : scrollY) - heroY);

    /** Sets a scalar uniform only when it changed: every set asks the on-demand shader for a frame. */
    const send = (name: string, v: number) => { if (sent[name] !== v && setUniform(name, v)) sent[name] = v; };

    /** Draws the Dolly's planes for the current scroll, the camera leaning a little toward the lamp. */
    const drawDolly = () => {
      if (dolly && travel && dollySeen) dolly.draw(prog, vp[0], vp[1] - dTop, (lx / Math.max(1, innerWidth)) * 2 - 1, (ly / Math.max(1, innerHeight)) * 2 - 1);
    };

    /** Everything the lamp lights: the shader, the hero's gold and copper, the nav pads, and the Dolly's lean.
     *  Returns false while the shader is not there to take it (not mounted yet, or no WebGL). */
    const push = () => {
      const ok = setUniform("u_lamp", [lx, ly]);
      setUniform("u_lens", lens);
      if (heroSeen) heroLight();
      const reach = Math.max(innerWidth, innerHeight) * 0.42;
      links.forEach((a, j) => {
        if (padX[j] === undefined) return; // not measured yet
        const v = padLit(Math.hypot(lx - padX[j], ly - headY), reach).toFixed(2);
        if (lit[j] !== v) { lit[j] = v; a.style.setProperty("--lit", v); }
      });
      drawDolly();
      return ok;
    };

    /** One scroll step: the board travels with the page (standing still while the passage is pinned), and the
     *  camera's depth follows the scroll through the passage. */
    const scrollFrame = () => {
      sRaf = 0;
      prog = progress(scrollY, dTop, travel);
      // calm: the board stays put behind the page, so scrolling a still costs no frames at all
      send("u_sy", calm() ? 0 : boardScroll(scrollY, dTop, travel));
      send("u_zoom", travel ? zoom(camera(prog)) : 0);
      if (heroSeen && !calm()) heroLight(); // the lamp stays on the screen while the hero moves under it
      drawDolly();
    };
    /** At most one scroll step per frame, however many scroll events arrive. */
    const onScroll = () => { if (!sRaf) sRaf = requestAnimationFrame(scrollFrame); };

    /** Lays the board out for the hero as it is now, and finds the passage on the page. */
    const measure = () => {
      mRaf = 0;
      const hr = hero.getBoundingClientRect(), fr = fig.getBoundingClientRect();
      if (!hr.width || !fr.width) return;
      heroX = hr.left + scrollX; heroY = hr.top + scrollY; headY = head.offsetHeight / 2;
      padX = links.map((a) => a.getBoundingClientRect().left + PAD_X);
      const input: BoardInput = {
        w: hr.width, h: hr.height, head: head.offsetHeight, gutter: parseFloat(getComputedStyle(hero).paddingLeft) || 0,
        fig: { x: fr.left - hr.left, y: fr.top - hr.top, w: fr.width }, nav: padX.map((x) => x - hr.left), wide: innerWidth > 860,
      };
      // redraw the board only when something it is laid out from has moved: a redraw cuts any pulse in flight short
      const now = JSON.stringify(input, (_, v) => (typeof v === "number" ? Math.round(v * 2) / 2 : v));
      if (now !== drawn) {
        drawn = now;
        plan = planBoard(input);
        built?.stop();
        built = buildBoard(svg, plan, hr.width, hr.height, lx - heroX, ly + scrollY - heroY, "db-");
        layer.toggleAttribute("data-parts", !!plan.parts); // the corner parts show only when their routes were laid
      }
      if (passage && stage) {
        dTop = passage.getBoundingClientRect().top + scrollY;
        travel = calm() ? 0 : Math.max(0, passage.offsetHeight - stage.offsetHeight);
        vp = vanish(innerWidth / 2, dTop + stage.offsetHeight / 2);
        setUniform("u_vp", vp);
        if (!travel) dolly?.reset(); // the calm layout: the stylesheet lays the planes out flat
      }
      scrollFrame();
      push();
    };
    /** Asks for one measure on the next frame (resizes arrive in bursts). */
    const remeasure = () => { if (!mRaf && !dead) mRaf = requestAnimationFrame(measure); };
    /** The canvas can mount a beat after this effect: keep offering the first frame's uniforms until it takes them. */
    const offer = () => { wRaf = 0; if (push()) { setUniform("u_vp", vp); scrollFrame(); } else if (tries++ < 90) wRaf = requestAnimationFrame(offer); };

    /** One settling step: the lamp eases to the pointer, the lens to its pull, the rings travel; stops once still. */
    const tick = (now: number) => {
      raf = 0;
      if (document.hidden) { last = 0; return; }
      if (calm()) { // one still: the lamp back on its hook, no rings, no pulses
        lx = tx = innerWidth * REST[0]; ly = ty = innerHeight * REST[1]; lens = lensT = restLens(); last = 0;
        rings.fill(0); born.fill(0); ringsLive = false; setUniform("u_ring", rings);
        built?.stop(); push();
        return;
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      let busy = false;
      if (Math.abs(tx - lx) + Math.abs(ty - ly) > 0.4) { const k = 1 - Math.exp(-dt * 9); lx += (tx - lx) * k; ly += (ty - ly) * k; busy = true; } else { lx = tx; ly = ty; }
      if (Math.abs(lensT - lens) > 0.004) { lens += (lensT - lens) * (1 - Math.exp(-dt * 5)); busy = true; } else lens = lensT;
      if (ringsLive) {
        ringsLive = false;
        const span = Math.max(innerWidth, innerHeight);
        for (let i = 0; i < 4; i++) {
          if (!born[i]) continue;
          const age = (now - born[i]) / 1000;
          if (age >= RING_LIFE) { born[i] = 0; rings[i * 4 + 3] = 0; continue; }
          rings[i * 4 + 2] = Math.max(0, age) * span * 0.42;
          rings[i * 4 + 3] = amp[i] * Math.exp(-Math.max(0, age) * 0.85) * (1 - sstep(RING_LIFE - 0.5, RING_LIFE, age));
          ringsLive = true;
        }
        setUniform("u_ring", rings);
        busy = busy || ringsLive;
      }
      push();
      if (busy) raf = requestAnimationFrame(tick); else last = 0;
    };
    /** Starts the settling loop if it is asleep. */
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

    /** Starts a ring at a screen point, in the oldest of the four slots. */
    const ring = (x: number, y: number, a: number) => {
      const i = ringAt++ % 4;
      rings[i * 4] = x; rings[i * 4 + 1] = y; rings[i * 4 + 2] = 0; rings[i * 4 + 3] = a;
      amp[i] = a; born[i] = performance.now(); ringsLive = true;
      kick();
    };

    /** Sends a pulse down route `i` (out of the chip with `out`), unless the page is calm or the hero is off screen. */
    const fire = (i: number, out = false) => { if (!calm() && heroSeen) built?.pulse(i, out); };

    /** While the pointer has lately been on the hero, a route carries a pulse every few seconds; left alone, the
     *  board goes quiet and this stops rescheduling itself. */
    const armBeat = () => {
      if (beat) return;
      beat = window.setTimeout(() => {
        beat = 0;
        if (calm() || document.hidden || !heroSeen || !plan || !built || performance.now() - lastHero > BEAT_FOR) return;
        const n = plan.routes.length - plan.nav;
        if (n > 0) fire(plan.nav + Math.floor(Math.random() * n), Math.random() < 0.5);
        armBeat();
      }, 2300 + Math.random() * 1500);
    };

    /** Blinks a nav pad's LED. */
    const flash = (a: HTMLElement) => { a.setAttribute("data-db-on", ""); later(() => a.removeAttribute("data-db-on"), 420); };
    /** Power-up: the chip answers every nav pad in turn, then the other routes, and a soft ring leaves it. */
    const boot = () => {
      layer.removeAttribute("data-off");
      if (calm() || !plan || !built || !heroSeen) return;
      const r = fig.getBoundingClientRect(), p = plan;
      ring(r.left + r.width / 2, r.top + r.height / 2, 0.7);
      p.routes.forEach((_, i) => later(() => { fire(i, true); if (i < p.nav && links[i] && !calm()) flash(links[i]); }, 240 + i * 150));
    };
    /** RST: everything goes dark for a moment, then the board boots again. */
    const reboot = () => {
      if (calm()) return;
      dropTimers(); built?.stop();
      links.forEach((a) => a.removeAttribute("data-db-on"));
      layer.setAttribute("data-off", "");
      later(boot, 320);
    };

    /** The pointer carries the lamp; while it is on the hero the board keeps ticking over. */
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || calm()) return; // a finger is not a lamp: it only taps (rings)
      const onHero = heroSeen && e.target instanceof Node && hero.contains(e.target);
      tx = e.clientX; ty = e.clientY; lensT = onHero ? 1 : LENS_PAGE; // over the sections' text the lens pulls less
      if (onHero) { lastHero = performance.now(); armBeat(); }
      kick();
    };
    /** The pointer left the window: the lamp swings back to its hook. */
    const onLeave = () => { tx = innerWidth * REST[0]; ty = innerHeight * REST[1]; lensT = restLens(); kick(); };
    /** A press on the board at a screen point: a ring from it, and on the hero a pulse down the nearest route (or,
     *  on the chip, out of every route at once). */
    const press = (target: EventTarget | null, x: number, y: number, a: number) => {
      const t = target instanceof Element ? target : null;
      if (calm() || !t || t.closest(CHROME)) return;
      ring(x, y, a);
      if (!built || !plan || !heroSeen || !hero.contains(t)) return;
      if (t.closest(".pt-photo")) { plan.routes.forEach((_, i) => fire(i, true)); return; } // pressed, the chip answers on every route
      if (t.closest(OWN)) return;
      const i = nearestRoute(plan.routes, x + scrollX - heroX, y + scrollY - heroY);
      if (i >= 0) fire(i);
    };
    /** A mouse press acts at once; a touch waits to see whether it was a tap. */
    const onDown = (e: PointerEvent) => {
      // a finger that goes on to scroll is not a tap: wait for it to lift where it landed
      if (e.pointerType === "touch") { tap = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
      if (e.button === 0) press(e.target, e.clientX, e.clientY, 1);
    };
    /** A finger lifted where it landed was a tap: press the board there. */
    const onUp = (e: PointerEvent) => {
      if (!tap || tap.id !== e.pointerId) return;
      const still = Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12;
      tap = null;
      if (still) press(e.target, e.clientX, e.clientY, 0.8);
    };
    /** The browser took the touch for a scroll: no tap. */
    const onCancel = () => { tap = null; };
    /** A nav pad hovered or focused sends its pulse down its route into the chip. */
    const onPad = (e: Event) => {
      const j = links.indexOf(e.currentTarget as HTMLElement);
      if (plan && j >= 0 && j < plan.nav) fire(j);
    };

    const seen = new IntersectionObserver((ens) => {
      for (const en of ens) {
        if (en.target === hero) heroSeen = en.isIntersecting;
        else { dollySeen = en.isIntersecting; if (dollySeen) drawDolly(); }
      }
    }, { rootMargin: "20% 0px" });
    seen.observe(hero);
    if (passage) seen.observe(passage);
    const ro = new ResizeObserver(remeasure);
    ro.observe(hero); ro.observe(fig); ro.observe(head);
    const heroIn = hero.querySelector<HTMLElement>(".ly-hero-in");
    if (heroIn) ro.observe(heroIn); // the copy reflowing moves the portrait inside a hero of the same size
    if (passage) ro.observe(passage);
    // reduced motion / performance mode toggled while here: the layout of the passage changes with it
    /** Settles into (or out of) the still, and lays the passage out again for it. */
    const onCalm = () => { remeasure(); kick(); };
    const mo = new MutationObserver(onCalm);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    mq.addEventListener("change", onCalm);
    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("pointerdown", onDown, { passive: true });
    addEventListener("pointerup", onUp, { passive: true });
    addEventListener("pointercancel", onCancel, { passive: true });
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", remeasure, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", kick);
    links.forEach((a) => { a.addEventListener("pointerenter", onPad); a.addEventListener("focus", onPad); });
    const rst = layer.querySelector<HTMLButtonElement>(".db-rst");
    rst?.addEventListener("click", reboot);
    document.fonts?.ready.then(remeasure); // the nav pads move once the header's font is in

    measure();
    offer();
    kick();
    later(boot, 700);
    later(remeasure, 1400); // once the hero's entrance has settled

    return () => {
      dead = true; // a late font-ready callback must not redraw a board that is gone
      cancelAnimationFrame(raf); cancelAnimationFrame(sRaf); cancelAnimationFrame(mRaf); cancelAnimationFrame(wRaf);
      dropTimers(); clearTimeout(beat);
      seen.disconnect(); ro.disconnect(); mo.disconnect();
      mq.removeEventListener("change", onCalm);
      removeEventListener("pointermove", onMove); removeEventListener("pointerdown", onDown);
      removeEventListener("pointerup", onUp); removeEventListener("pointercancel", onCancel);
      removeEventListener("scroll", onScroll); removeEventListener("resize", remeasure);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", kick);
      links.forEach((a) => { a.removeEventListener("pointerenter", onPad); a.removeEventListener("focus", onPad); a.style.removeProperty("--lit"); a.removeAttribute("data-db-on"); });
      rst?.removeEventListener("click", reboot);
      built?.stop(); svg.replaceChildren(); dolly?.reset();
      layer.removeAttribute("data-parts"); layer.removeAttribute("data-off");
    };
  }, [root, setUniform]);
}

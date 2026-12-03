"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { DEPTH, STAGE, TOP, camFor, clamp, heroSink, restSinks, ridge, sinksAt, sstep, walkStep, type Sinks } from "./dunes";
import { LAND } from "./land";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
/** A burst needs a press on open sky: the name, or one of the page's bare containers (a gap between things), never a
 *  control, a card or a line of text someone may be selecting. */
const SKY = ".ly, .stage, .ly-hero, .ly-hero-in, .ly-hero-copy, .ly-hero-pt, .nd-hero, .ly-sec, .ly-body, .ly-foot, .ly-foot-mini, .nd-ttl, .nd-about, .ab, .ab-grid, .ly-xp, .ly-xp-in, .ly-xp-roles, .ly-st, .ly-st-body, .ly-contact, .qz, .wk";
const BANDS = ["far", "mid", "near"] as const;
const FIRE_DX = 132; // the fire sits this many units right of the tent's foot (the Camp drawing in index.tsx)
const CAMP_BOX = { x: 95, y: 20 }; // the tent's foot inside the camp drawing's box, from its left and bottom edges
const PAD = 170; // px of cloud bank around the About places: the shader frays and fades its rim inside this margin

/** Night Dunes' one effect, on the page root. It turns the scroll into the walk (the bands slide and sink, the walker
 *  rides the near ridge and steps with the ground covered, signposts and the camp are stood on the ridge), feeds the
 *  sky shader (Warp: streaks from the eased pointer while it moves, a burst on a press of empty sky; the stars'
 *  small parallax; the camp's glow), runs the Fog Map behind the About places (their box, the clearing that follows
 *  the pointer, the cloud's drift while the pointer is on it) and writes each section title on the first time it
 *  arrives. One rAF, alive only while something is still moving; the shader draws on demand, so a still page costs
 *  nothing. Calm: the land is one still drawing under the hero, the sky a still frame. Undone on unmount. */
export function useNightDunesMotion(root: RefObject<HTMLElement | null>) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    const world = el?.querySelector<HTMLElement>(".nd-world"), hero = el?.querySelector<HTMLElement>("#top");
    const far = world?.querySelector<HTMLElement>(".nd-far"), mid = world?.querySelector<HTMLElement>(".nd-mid"), near = world?.querySelector<HTMLElement>(".nd-near");
    const fore = world?.querySelector<HTMLElement>(".nd-fore"), walker = world?.querySelector<HTMLElement>(".nd-walker");
    if (!el || !world || !hero || !far || !mid || !near || !fore || !walker) return;
    const layer = { far, mid, near };
    const copy = hero.querySelector<HTMLElement>(".ly-hero-copy");
    const legA = walker.querySelector<SVGGElement>(".nd-w-la"), legB = walker.querySelector<SVGGElement>(".nd-w-lb"), staff = walker.querySelector<SVGGElement>(".nd-w-staff");
    const camp = near.querySelector<HTMLElement>(".nd-camp"), fire = camp?.querySelector<SVGGElement>(".nd-fire") ?? null;
    const signs = Array.from(near.querySelectorAll<HTMLElement>(".nd-sign"));
    const titles = Array.from(el.querySelectorAll<HTMLElement>(".nd-ttl"));
    const about = el.querySelector<HTMLElement>(".nd-about"), places = about ? Array.from(about.querySelectorAll<HTMLElement>(".ab-place")) : [];
    const dunes = LAND.near.dunes, nearLen = LAND.near.len;

    // what the screen measures: a unit in px, the viewport, how far the page scrolls, the hero's room, where things stand
    let u = 1, vw = 1, vh = 1, view = 1, maxScroll = 1, base = 0, walkX = 380, campX = 0, campY = 985, fireY = 985;
    let rest: Sinks = { far: 0, mid: 0, near: 0 };
    // the walk: camera and sinks ease toward what the scroll asks for; the walk cycle follows the ground covered
    let cam = 0, camT = 0, phase = 0, dir = 1, amp = 0;
    let sink: Sinks = { far: 0, mid: 0, near: 0 }, sinkT: Sinks = { far: 0, mid: 0, near: 0 };
    // Warp: the pointer and its eased twin, the streak amount, the burst and the streak phase
    let tx = 0, ty = 0, px = 0, py = 0, amt = 0, burst = 0, ph = 0, lastMove = -1e9, over = false;
    // Fog Map: is About near the screen, the clearing (in the map's own box, so it rides the scroll), the cloud's clock
    let mapNear = false, fx = -1, fy = 0, fr = 150, ft = 0;
    let raf = 0, last = 0, mraf = 0, walking = false, alive = true, quiet = false;
    const lit = places.map(() => -1);
    const sent: Record<string, string> = {};

    /** Hands one uniform to the shader, only when it changed (every accepted change asks the runtime for a frame). */
    const send = (name: string, v: number[]) => {
      const key = v.map((n) => n.toFixed(2)).join(",");
      if (sent[name] === key) return;
      if (setUniform(name, v.length === 1 ? v[0] : v)) sent[name] = key; // false while the canvas is not mounted: try again next time
    };

    /** How far the stars have slid against the walk, in CSS px: a twenty-fifth of the ground covered, in half-pixel
     *  steps so a slow scroll does not ask for a new sky every frame. */
    const stars = () => Math.round(cam * u * 0.04 * 2) / 2;

    /** Where the scroll says the camera and the land should be. */
    const aim = () => {
      camT = camFor(scrollY / maxScroll, view, nearLen);
      sinkT = sinksAt(scrollY, maxScroll, vh, base, rest);
    };

    /** Reads the layout: the unit, the hero's room for the land, and where the camp and each signpost stand. */
    const measure = () => {
      mraf = 0;
      vw = innerWidth; vh = innerHeight;
      u = far.getBoundingClientRect().height / (STAGE - TOP.far) || 1; // the CSS sizes the bands; this is one unit in px
      view = vw / u;
      maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
      rest = restSinks(u, Math.max(120, vh * 0.13));
      base = heroSink(copy ? copy.getBoundingClientRect().bottom + scrollY : 0, vh, u);
      walkX = Math.min(380, view * 0.3);
      // the camp: two thirds across the last screen of the walk
      campX = camFor(1, view, nearLen) + view * (vw < 700 ? 0.58 : 0.66);
      campY = ridge(dunes, campX); fireY = ridge(dunes, campX + FIRE_DX);
      if (camp) {
        camp.style.setProperty("--x", (campX - CAMP_BOX.x).toFixed(1));
        camp.style.setProperty("--y", (STAGE - campY - CAMP_BOX.y).toFixed(1));
        camp.style.setProperty("--fy", (fireY - campY + 4).toFixed(1)); // the fire stands on its own ground, a touch low so it reads as nearer
        fire?.setAttribute("transform", `translate(0 ${(fireY - campY + 4).toFixed(1)})`);
      }
      // a signpost for each section, where the walker is when that section's title comes up the screen
      signs.forEach((s, i) => {
        const sec = document.getElementById(s.dataset.sec ?? "");
        if (!sec) { s.hidden = true; return; }
        const x = camFor((sec.getBoundingClientRect().top + scrollY - vh * 0.2) / maxScroll, view, nearLen) + walkX + 150;
        s.style.setProperty("--x", x.toFixed(1));
        s.style.setProperty("--y", (STAGE - ridge(dunes, x) - 3).toFixed(1));
        s.style.setProperty("--r", `${((i % 2 ? 1 : -1) * (1.5 + (i % 3))).toFixed(1)}deg`);
      });
      // the CSS still of the Fog Map (calm visitors, no WebGL) sits behind the same tiles
      if (about && places.length) {
        let t0 = Infinity, b0 = -Infinity;
        for (const t of places) { t0 = Math.min(t0, t.offsetTop); b0 = Math.max(b0, t.offsetTop + t.offsetHeight); }
        about.style.setProperty("--nd-map-t", `${t0 - 70}px`);
        about.style.setProperty("--nd-map-h", `${b0 - t0 + 140}px`);
      }
      world.setAttribute("data-set", "");
      aim();
    };

    /** Places the land and the walker for the current camera, sinks and walk cycle. */
    const place = () => {
      const c = cam * u;
      for (const b of BANDS) layer[b].style.transform = `translate3d(${(-c * DEPTH[b]).toFixed(2)}px,${(sink[b] * u).toFixed(2)}px,0)`;
      fore.style.transform = `translate3d(${(-c * DEPTH.fore).toFixed(2)}px,${(sink.near * 1.35 * u).toFixed(2)}px,0)`; // the tufts are nearest: they drop away fastest
      const wx = cam + walkX, gy = ridge(dunes, wx), slope = (ridge(dunes, wx + 8) - ridge(dunes, wx - 8)) / 16;
      const swing = Math.sin(phase) * 26 * amp, bob = -Math.abs(Math.sin(phase)) * 6 * amp;
      walker.style.transform = `translate3d(${(walkX * u).toFixed(2)}px,${((gy - STAGE + sink.near + bob + 4) * u).toFixed(2)}px,0) translate(-50%,0) rotate(${(Math.atan(slope) * 20).toFixed(2)}deg) scaleX(${dir})`;
      legA?.setAttribute("transform", `rotate(${swing.toFixed(2)} 27 70)`);
      legB?.setAttribute("transform", `rotate(${(-swing).toFixed(2)} 33 70)`);
      staff?.setAttribute("transform", `rotate(${(-swing * 0.35).toFixed(2)} 45 36)`);
    };

    /** The About places' box plus room for the cloud to close in around them, in viewport px; also lights each tile by
     *  how deep it sits in the clearing. Null when there are no places. */
    const mapBox = (): [number, number, number, number] | null => {
      if (!places.length) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const rs = places.map((t) => t.getBoundingClientRect());
      for (const r of rs) { x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); }
      const bx = x0 - PAD, by = y0 - PAD;
      rs.forEach((r, i) => {
        const v = fx < 0 ? 0 : 1 - sstep(0.5, 0.95, Math.hypot(r.left + r.width / 2 - bx - fx, r.top + r.height / 2 - by - fy) / Math.max(1, fr * 1.5));
        if (Math.abs(v - lit[i]) > 0.02) { lit[i] = v; places[i].style.setProperty("--nd-lit", v.toFixed(2)); }
      });
      return [bx, by, x1 - x0 + 2 * PAD, y1 - y0 + 2 * PAD];
    };

    /** The Fog Map for this frame: hands the shader the box, eases the clearing toward the pointer (or the middle) and
     *  lets the cloud drift while the pointer is on the map. Returns true while it still wants frames. */
    const fog = (now: number, dt: number): boolean => {
      const b = mapNear ? mapBox() : null;
      if (!b) { send("u_map", [0, 0, 0, 0]); return false; }
      const on = over && tx > b[0] && tx < b[0] + b[2] && ty > b[1] && ty < b[1] + b[3];
      const gx = on ? tx - b[0] : b[2] / 2, gy = on ? ty - b[1] : b[3] / 2, gr = clamp((b[3] - 2 * PAD) * 1.5, 170, 260) * (on ? 1 : 0.86);
      if (fx < 0) { fx = gx; fy = gy; fr = gr; } // first sight: the clearing starts where it belongs
      const k = 1 - Math.exp(-dt * 7);
      fx += (gx - fx) * k; fy += (gy - fy) * k; fr += (gr - fr) * (1 - Math.exp(-dt * 4));
      const moving = Math.abs(gx - fx) + Math.abs(gy - fy) + Math.abs(gr - fr) > 0.6, drifting = on && now - lastMove < 6000;
      if (moving || drifting) ft += dt;
      send("u_map", b);
      send("u_fog", [b[0] + fx, b[1] + fy, fr, ft]);
      return moving || drifting;
    };

    /** The camp's glow: where the fire is on screen and how much of the last screen has arrived. */
    const glow = () => {
      const z = maxScroll > 1.6 * vh ? sstep(maxScroll - 0.9 * vh, maxScroll, scrollY) : 0;
      world.toggleAttribute("data-camp", z > 0.05);
      send("u_camp", z > 0.01 ? [(campX + FIRE_DX - cam) * u, vh - (STAGE - fireY - sink.near + 20) * u, z] : [0, 0, 0]);
    };

    /** One frame: the camera and the land ease after the scroll, the walk cycle advances, the sky's streaks follow the
     *  pointer and fade when it rests, the map updates; keeps going only while something still moves. */
    const tick = (now: number) => {
      raf = 0;
      if (!alive || document.hidden) { last = 0; return; }
      if (calm()) { still(); return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60, k = 1 - Math.exp(-dt * 6);
      last = now;
      const prev = cam;
      cam += (camT - cam) * k;
      if (Math.abs(camT - cam) < 0.15) cam = camT;
      let busy = cam !== camT;
      const ks = 1 - Math.exp(-dt * 14); // the land sinks almost with the scroll: the cream band must be gone before the next section's text is over it
      for (const b of BANDS) {
        sink[b] += (sinkT[b] - sink[b]) * ks;
        if (Math.abs(sinkT[b] - sink[b]) < 0.1) sink[b] = sinkT[b]; else busy = true;
      }
      const moved = cam - prev, striding = Math.abs(moved) > 0.11;
      [phase, dir] = walkStep(phase, dir, moved);
      amp += ((striding ? 1 : 0) - amp) * (1 - Math.exp(-dt * (striding ? 12 : 5)));
      if (!striding && amp < 0.01) amp = 0; else busy = true;
      if (amp > 0.2 !== walking) { walking = amp > 0.2; walker.toggleAttribute("data-walking", walking); }
      place();
      // Warp: full in the hero's sky, quieter behind the sections; it fades a moment after the pointer rests
      const hi = scrollY < vh * 0.55, want = over && now - lastMove < 1400 ? (hi ? 1 : 0.24) : 0;
      amt += (want - amt) * (1 - Math.exp(-dt * (want > amt ? 4 : 2.2)));
      if (want === 0 && amt < 0.004) amt = 0;
      burst *= Math.exp(-dt * 2.6);
      if (burst < 0.004) burst = 0;
      const kp = 1 - Math.exp(-dt * 12);
      px += (tx - px) * kp; py += (ty - py) * kp;
      if (amt > 0 || burst > 0 || want > 0) { ph += dt * (1 + 5 * burst); busy = true; } // a burst runs the dashes faster instead of jumping them
      if (amt > 0 || burst > 0) send("u_ptr", [px, py]); // an origin with no streaks on it is not worth a frame
      send("u_warp", [amt, burst, ph]);
      send("u_cam", [stars()]);
      glow();
      if (fog(now, dt)) busy = true;
      if (busy) raf = requestAnimationFrame(tick); else last = 0;
    };
    /** Starts the loop if it is asleep (and the tab is showing). */
    const kick = () => { if (!raf && alive && !document.hidden) raf = requestAnimationFrame(tick); };

    /** The calm still: the whole land standing under the hero (the CSS lets it scroll away with the page), the walker
     *  at rest, a plain starry sky, no map in the shader (a CSS still shows instead). */
    const still = () => {
      cam = camT = 0; phase = 0; dir = 1; amp = 0; amt = burst = 0; last = 0;
      sink = { far: base, mid: base, near: Math.min(base, rest.near) };
      sinkT = { ...sink };
      walking = false; walker.removeAttribute("data-walking"); world.removeAttribute("data-camp");
      place();
      send("u_warp", [0, 0, ph]); send("u_cam", [0]); send("u_map", [0, 0, 0, 0]); send("u_camp", [0, 0, 0]);
    };

    /** Enters or leaves the calm mode (also the first run): the walk needs the fixed world and the armed titles. */
    const mode = () => {
      cancelAnimationFrame(raf); raf = 0;
      quiet = calm();
      el.toggleAttribute("data-walk", !quiet);
      el.toggleAttribute("data-armed", !quiet);
      measure();
      if (quiet) { still(); return; }
      cam = camT; sink = { ...sinkT }; // land where the scroll already is, with no run-up
      place();
      kick();
    };

    /** The scroll moved: aim the camera and the land at it and wake the loop. */
    const onScroll = () => { if (calm()) return; aim(); kick(); };
    /** The screen or the page changed size: measure again, once per frame at most. */
    const onResize = () => { if (!mraf) mraf = requestAnimationFrame(() => { measure(); if (calm()) still(); else kick(); }); };
    /** The pointer moved: the streaks radiate from it for as long as it keeps moving. */
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || calm()) return; // a finger moving is a scroll, not a pointer in the sky
      tx = e.clientX; ty = e.clientY;
      if (amt === 0 && burst === 0) { px = tx; py = ty; } // nothing showing: start from here, not from where it last was
      over = true; lastMove = performance.now();
      kick();
    };
    /** The pointer left the page: let the streaks fade. */
    const onLeave = () => { over = false; kick(); };
    /** A press on open sky punches a burst from that point. */
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (calm() || e.button !== 0 || !t?.matches || !(t.matches(SKY) || t.closest(".ly-name"))) return;
      tx = e.clientX; ty = e.clientY;
      if (amt < 0.05 || e.pointerType === "touch") { px = tx; py = ty; }
      burst = scrollY < vh * 0.55 ? 1 : 0.55; // the punch is softer behind the sections
      if (e.pointerType !== "touch") { over = true; lastMove = performance.now(); }
      kick();
    };

    mode();
    // the first paint may come before the canvas has its program: hand the sky its start once it does
    let tries = 0;
    /** Retries the first uniform for a few frames until the shader accepts it. */
    const prime = () => { if (!alive) return; send("u_cam", [stars()]); if (sent.u_cam === undefined && tries++ < 40) requestAnimationFrame(prime); };
    prime();

    // titles are written on the first time they arrive
    const arrive = new IntersectionObserver((es) => es.forEach((en) => {
      if (en.isIntersecting) { (en.target as HTMLElement).dataset.in = ""; arrive.unobserve(en.target); }
    }), { threshold: 0.4 });
    titles.forEach((t) => arrive.observe(t));
    // the hero's twinkles, the camp's flicker and the map only run while they are near the screen
    const seen = new IntersectionObserver((es) => es.forEach((en) => {
      if (en.target === hero) el.toggleAttribute("data-hero", en.isIntersecting);
      else { mapNear = en.isIntersecting; if (!mapNear) fx = -1; kick(); }
    }), { rootMargin: "160px 0px" });
    seen.observe(hero);
    if (about) seen.observe(about);
    const ro = new ResizeObserver(onResize); // the page grows as sections mount: the walk's length and the signposts follow
    ro.observe(el);
    const onMode = () => { if (calm() !== quiet) mode(); }; // <html> gets other classes too: only a real change of mode restarts
    const mo = new MutationObserver(onMode); // performance mode toggled
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", onMode);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onResize, { passive: true });
    addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointerdown", onDown);
    document.addEventListener("visibilitychange", kick);
    document.fonts?.ready.then(() => { if (alive) onResize(); }); // the hand-lettered name changes the hero's height when its face arrives

    return () => {
      alive = false;
      cancelAnimationFrame(raf); cancelAnimationFrame(mraf);
      arrive.disconnect(); seen.disconnect(); ro.disconnect(); mo.disconnect();
      mq.removeEventListener("change", onMode);
      removeEventListener("scroll", onScroll); removeEventListener("resize", onResize); removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", kick);
      for (const a of ["data-walk", "data-armed", "data-hero"]) el.removeAttribute(a);
      places.forEach((t) => t.style.removeProperty("--nd-lit"));
    };
  }, [root, setUniform]);
}

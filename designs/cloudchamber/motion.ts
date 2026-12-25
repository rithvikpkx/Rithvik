"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { getScale, shaderTime, type UniformValue } from "@/lib/shader/runtime";
import { pointBudget } from "@/lib/shader/helpers";
import { ALPHA_RANGE, META, POINTS } from "./meta";
import { cmPx, fromView, inSource, shouldEmit, toView, type Emit, type Vec2 } from "./chamber";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

const EVENTS = 6; // u_e0..u_e5, reused round-robin
const KIND = { magnet: 1, pair: 2, burst: 3, muon: 4 } as const;
const NODES = ".pt-node, .cl-node"; // the hero's contact buttons: a press fires a pair from the button
const SKIP = "a, button, input, textarea, select, label, summary, [contenteditable]"; // real controls keep their clicks
const TEXT = ".ly-hero-copy"; // copy stays selectable
const TAG_MS = 1900; // how long an event's hand label stays

/** Cloud Chamber's mount(): feeds the hero's chamber. It measures where the source (the portrait), the copy column
 *  and the 1 cm bar sit; carries the pointer as the magnet pole (`u_mag`), which knocks out an electron now and then
 *  as it moves; fires bursts, pairs and a muon through the name into six event slots stamped with the shader's clock
 *  (the shader ages them, so no loop runs here); labels each event like a hand note on a chamber photograph; plays
 *  the section muons as they scroll in; and fires a pair from a pressed Contact button. Calm: the composed still, no
 *  input. Everything is undone on unmount. */
export function useChamberMotion(root: RefObject<HTMLElement | null>) {
  const setU = useShaderUniforms();
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const $ = <T extends Element>(s: string) => el.querySelector<T>(s);
    const hero = $<HTMLElement>("#top"), host = $<HTMLElement>("#cc-gl"), world = $<HTMLElement>(".cc-world");
    const photo = $<HTMLElement>(".ly-hero .pt-photo"), copy = $<HTMLElement>(".ly-hero-copy"), name = $<HTMLElement>(".ly-name"), tag = $<HTMLElement>(".cc-tag");
    if (!hero || !host) return;
    const offs: (() => void)[] = [];
    const on = (t: EventTarget | null, ev: string, fn: EventListener, o?: AddEventListenerOptions) => { if (!t) return; t.addEventListener(ev, fn, o); offs.push(() => t.removeEventListener(ev, fn, o)); };
    const set = (n: string, v: UniformValue) => setU(n, v);

    // the section muons wait to condense only when motion is allowed, so calm visitors see them resting
    const arm = () => el.toggleAttribute("data-cc-armed", !calm());
    arm();
    const seen = new IntersectionObserver((en) => en.forEach((e) => {
      if (e.isIntersecting) { (e.target as HTMLElement).dataset.seen = ""; seen.unobserve(e.target); }
    }), { threshold: 0, rootMargin: "0px 0px -15% 0px" });
    el.querySelectorAll(".cc-trk").forEach((t) => seen.observe(t));

    // layout, measured on changes only: the source, the copy column, the budget share, the scale bar
    let src: number[] = [0, 0, 0, 0];
    const measure = () => {
      const h = host.getBoundingClientRect();
      if (!h.width || !h.height) return;
      if (photo) {
        const p = photo.getBoundingClientRect(), d = photo.offsetWidth || p.width; // offsetWidth ignores the intro scale
        const [x, y] = toView(p.left - h.left + p.width / 2, p.top - h.top + p.height / 2, h.width, h.height);
        src = [x, y, d / h.height, 0];
        set("u_src", src);
      }
      if (copy) {
        const c = copy.getBoundingClientRect();
        const [x, y] = toView(c.left - h.left + c.width / 2, c.top - h.top + c.height / 2, h.width, h.height);
        set("u_copy", [x, y, c.width / h.height, c.height / h.height]);
      }
      // the runtime trims points on small screens; the shader widens droplets by the same share so lines keep their weight
      set("u_dens", pointBudget(POINTS, h.width * h.height, getScale(), META.shader?.scale ?? 0.6) / POINTS);
      set("u_calm", calm() ? 1 : 0);
      world?.style.setProperty("--cc-cm", `${cmPx(h.height, ALPHA_RANGE).toFixed(1)}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    [host, photo, copy].forEach((n) => n && ro.observe(n));
    document.fonts?.ready.then(measure);
    const late = setTimeout(measure, 900); // the portrait scales in; take its resting place once it has settled
    // performance mode or reduced motion toggled: switch the still on or off and re-arm the muons
    const mo = new MutationObserver(() => { arm(); measure(); if (calm()) leave(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onMq = () => { arm(); measure(); };
    mq.addEventListener("change", onMq);
    offs.push(() => mq.removeEventListener("change", onMq));

    /** Stamps one event in the next slot with the shader's clock; the shader ages and retires it. */
    let slot = 0;
    const fire = (x: number, y: number, kind: number) => { set(`u_e${slot}`, [x, y, shaderTime(), kind]); slot = (slot + 1) % EVENTS; };
    const local = (cx: number, cy: number): Vec2 => { const h = host.getBoundingClientRect(); return toView(cx - h.left, cy - h.top, h.width, h.height); };

    /** Shows the hand label beside an event for a moment (view units in, clamped inside the hero). */
    let tagTimer = 0;
    const label = (text: string, v: Vec2, dx = 6, dy = -8) => {
      if (!tag) return;
      const h = host.getBoundingClientRect(), [x, y] = fromView(v, h.width, h.height);
      tag.textContent = text;
      tag.style.transform = `translate(${Math.round(Math.min(h.width - 130, Math.max(8, x + dx)))}px, ${Math.round(Math.min(h.height - 28, Math.max(8, y + dy)))}px)`;
      tag.dataset.on = "";
      clearTimeout(tagTimer);
      tagTimer = window.setTimeout(() => { delete tag.dataset.on; }, TAG_MS);
    };
    /** The source fires: seven alphas at once from a random base angle, labelled at the first one's end. */
    const burst = () => {
      if (!src[2]) return;
      const base = Math.random() * Math.PI * 2, reach = src[2] + ALPHA_RANGE;
      fire(base, 0, KIND.burst);
      label("α · 5.30 MeV", [src[0] + Math.cos(base) * reach, src[1] + Math.sin(base) * reach]);
    };
    /** A gamma converts at `v`: an electron and a positron curl away from it in opposite senses. */
    const pair = (v: Vec2) => { fire(v[0], v[1], KIND.pair); label("e⁻ e⁺ pair", v, 14, 18); };

    // the magnet: a fine pointer over the hero is the pole; moving it knocks out an electron that spirals round it
    let mag: [number, number, number, number] = [0, 0, -10, 0], mRaf = 0, last: Emit = null;
    const push = () => { mRaf = 0; set("u_mag", [...mag]); };
    const leave = () => { if (mag[3]) { mag = [mag[0], mag[1], shaderTime(), 0]; set("u_mag", [...mag]); } };
    on(hero, "pointermove", (ev) => {
      const e = ev as PointerEvent;
      if (e.pointerType === "touch" || calm()) return;
      const v = local(e.clientX, e.clientY);
      mag = mag[3] ? [v[0], v[1], mag[2], 1] : [v[0], v[1], shaderTime(), 1]; // first contact stamps the fade-in
      if (!mRaf) mRaf = requestAnimationFrame(push);
      const t = performance.now() / 1000;
      if (shouldEmit(last, t, v[0], v[1])) { last = { t, x: v[0], y: v[1] }; fire(v[0], v[1], KIND.magnet); }
    }, { passive: true });
    on(hero, "pointerleave", leave);

    // a press: the photo (the source itself) or near it fires a burst; a contact button or open vapour fires a pair
    on(hero, "pointerdown", (ev) => {
      const e = ev as PointerEvent, tg = e.target as Element | null;
      if (calm() || e.button > 0 || !tg?.closest) return;
      if (tg.closest(".pt-photo")) { burst(); return; }
      const node = tg.closest(NODES);
      if (node) { const r = node.getBoundingClientRect(); pair(local(r.left + r.width / 2, r.top + r.height / 2)); return; }
      if (tg.closest(SKIP) || tg.closest(TEXT)) return;
      const v = local(e.clientX, e.clientY);
      if (inSource(v, src, 1.6)) burst(); else pair(v);
    });

    // the name: a fine pointer arriving on it lets one cosmic muon fall through it, at most every 1.5 s
    let lastMuon = 0;
    on(name, "pointerenter", (ev) => {
      const e = ev as PointerEvent, now = performance.now();
      if (calm() || e.pointerType === "touch" || now - lastMuon < 1500) return;
      lastMuon = now;
      fire(local(e.clientX, e.clientY)[0], 0, KIND.muon);
    });

    // Contact: a pressed button fires a pair from itself inside the chamber window
    const win = $<HTMLElement>(".cc-win"), pairEl = $<HTMLElement>(".cc-pair");
    on($("#contact"), "pointerdown", (ev) => {
      const node = (ev.target as Element | null)?.closest?.(".cl-node");
      if (!node || !win || !pairEl || calm()) return;
      const w = win.getBoundingClientRect(), n = node.getBoundingClientRect();
      pairEl.style.setProperty("--x", `${(n.left - w.left + n.width / 2).toFixed(1)}px`);
      pairEl.style.setProperty("--y", `${(n.top - w.top + n.height / 2).toFixed(1)}px`);
      pairEl.style.setProperty("--r", `${Math.round(Math.random() * 360)}deg`);
      delete pairEl.dataset.fire;
      void pairEl.offsetWidth; // restart the condensation animation from its first frame
      pairEl.dataset.fire = "";
    });

    return () => {
      offs.forEach((f) => f()); seen.disconnect(); ro.disconnect(); mo.disconnect();
      clearTimeout(late); clearTimeout(tagTimer); cancelAnimationFrame(mRaf);
      el.removeAttribute("data-cc-armed");
    };
  }, [root, setU]);
}

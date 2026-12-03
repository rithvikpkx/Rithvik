"use client";
import { useEffect } from "react";
import { SECTIONS } from "@/lib/designs/skin";
import { deform, hopFrom, letter, nearest, pull, release, settled, shown, step, touchIntent, type Letter } from "@/lib/fx/elastic";
import "./elastic.css";

const IDS = new Set<string>(SECTIONS.map((s) => `${s}-h`));
const SKIP = "a, button, input, textarea, select, label, [contenteditable]:not([contenteditable='false'])";
const MAX = 48; // longer titles stay put: the effect is for a word or two

/** One grabbed title: the per-letter copies laid over it, their springs, and the font size the pull scales with. */
type Rig = { h2: HTMLElement; layer: HTMLElement; spans: HTMLElement[]; base: string[]; tint: boolean[]; ls: Letter[]; fs: number; clipped: HTMLElement[] };

/** Performance mode or reduced motion: titles stay still. */
const calm = () => document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The section title under an event target, if it is one the effect may take (and the look has not opted out). */
function titleAt(t: EventTarget | null): HTMLElement | null {
  const el = t instanceof Element ? t : null;
  const h2 = el?.closest<HTMLElement>("h2[id]");
  if (!h2 || !IDS.has(h2.id) || !h2.closest("[data-skin]") || h2.isContentEditable || el?.closest(SKIP)) return null;
  if (getComputedStyle(h2).getPropertyValue("--fx-elastic").trim() === "off") return null;
  return h2;
}

/** Lays a one-letter copy over every visible glyph of the title (same font, colour, gradient and place, measured with
 *  a Range so the title's own markup is never touched), then hides the original's ink. Null if nothing to grab. */
function rig(h2: HTMLElement): Rig | null {
  const range = document.createRange(), walk = document.createTreeWalker(h2, NodeFilter.SHOW_TEXT);
  const layer = document.createElement("div");
  layer.className = "el-rig";
  layer.setAttribute("aria-hidden", "true");
  const spans: HTMLElement[] = [], base: string[] = [], tint: boolean[] = [], ls: Letter[] = [], clipped: HTMLElement[] = [];
  let fs = 0, prevSpace = true;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.nodeValue ?? "", el = n.parentElement;
    if (!el || !text.trim()) { prevSpace = true; continue; }
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    const clip = /text/.test(cs.backgroundClip || cs.getPropertyValue("-webkit-background-clip")) && cs.backgroundImage !== "none";
    const er = clip ? el.getBoundingClientRect() : null;
    if (clip && !clipped.includes(el)) clipped.push(el);
    let o = 0;
    for (const ch of Array.from(text)) {
      const len = ch.length, at = o;
      o += len;
      if (/\s/.test(ch)) { prevSpace = true; continue; }
      range.setStart(n, at); range.setEnd(n, at + len);
      const r = range.getBoundingClientRect();
      const word = prevSpace;
      prevSpace = false;
      if (r.width < 0.5 || r.height < 0.5) continue;
      if (spans.length >= MAX) return null;
      const s = document.createElement("span");
      s.textContent = shown(ch, cs.textTransform, word);
      const st = s.style;
      Object.assign(st, {
        left: `${r.left + scrollX}px`, top: `${r.top + scrollY}px`, height: `${r.height}px`, lineHeight: `${r.height}px`,
        fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, fontStretch: cs.fontStretch,
        fontVariationSettings: cs.fontVariationSettings, fontFeatureSettings: cs.fontFeatureSettings, fontVariant: cs.fontVariant,
        textShadow: cs.textShadow, opacity: cs.opacity,
        mixBlendMode: cs.mixBlendMode, // layered plates (Prism's anaglyph title) keep blending with each other inside the rig
      });
      st.setProperty("-webkit-text-stroke", `${cs.getPropertyValue("-webkit-text-stroke-width")} ${cs.getPropertyValue("-webkit-text-stroke-color")}`);
      const fill = cs.getPropertyValue("-webkit-text-fill-color"), see = (c: string) => !!c && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c);
      if (clip && er) { // a gradient clipped to the text: carry the slice of it this glyph showed
        Object.assign(st, { backgroundImage: cs.backgroundImage, backgroundSize: `${er.width}px ${er.height}px`, backgroundRepeat: "no-repeat", backgroundPosition: `${er.left - r.left}px ${er.top - r.top}px`, color: "transparent" });
        st.setProperty("-webkit-background-clip", "text"); st.setProperty("background-clip", "text");
        base.push(""); tint.push(false);
      } else {
        const c = see(fill) ? fill : see(cs.color) ? cs.color : "var(--ui-fg)";
        st.color = c; base.push(c); tint.push(true);
      }
      fs = Math.max(fs, parseFloat(cs.fontSize) || 0);
      spans.push(s);
      ls.push(letter(r.left + scrollX + r.width / 2, r.top + scrollY + r.height / 2));
    }
  }
  if (!spans.length) return null;
  layer.append(...spans);
  document.body.append(layer);
  h2.setAttribute("data-el-held", "");
  for (const el of clipped) el.setAttribute("data-el-clip", "");
  return { h2, layer, spans, base, tint, ls, fs: fs || 32, clipped };
}

/** Removes a rig's copies and gives the title its own ink back. */
function unrig(r: Rig) {
  r.layer.remove();
  r.h2.removeAttribute("data-el-held");
  for (const el of r.clipped) el.removeAttribute("data-el-clip");
}

/** Writes each copy's transform (strain and velocity stretch) and warms its colour toward the accent as it strains. */
function paint(r: Rig) {
  for (let i = 0; i < r.ls.length; i++) {
    const L = r.ls[i], { m, strain } = deform(r.ls, i), s = r.spans[i];
    s.style.transform = `matrix(${m[0].toFixed(4)},${m[1].toFixed(4)},${m[2].toFixed(4)},${m[3].toFixed(4)},${L.x.toFixed(2)},${L.y.toFixed(2)})`;
    if (r.tint[i]) s.style.color = strain < 0.02 ? r.base[i] : `color-mix(in srgb, var(--ui-accent) ${Math.round(strain * 85)}%, ${r.base[i]})`;
  }
}

/** Elastic Type for every look: grab any section title and stretch it like rubber; let go and it snaps back with an
 *  overshoot; tap it and a hop runs through the word. One delegated set of listeners for the whole page; nothing
 *  runs at rest (the loop lives only while a title moves). Mouse drags start after 4px; a touch has to start
 *  sideways, so a vertical swipe still scrolls; Alt or Shift drags still select text. */
export default function ElasticTitles() {
  useEffect(() => {
    let cur: Rig | null = null, raf = 0, last = 0;
    let press: { id: number; h2: HTMLElement; x0: number; y0: number; touch: boolean; on: boolean; gx: number } | null = null;
    const root = document.documentElement;

    /** One frame: step the springs, paint, and tear the rig down once it is home and nobody holds it. */
    const tick = (now: number) => {
      raf = 0;
      if (!cur) return;
      const dt = Math.min(0.033, Math.max(0.001, (now - (last || now - 16)) / 1000));
      last = now;
      step(cur.ls, dt, now, cur.fs * 3.6);
      paint(cur);
      if (settled(cur.ls)) { // home and still: sleep (a held title wakes on the next move; a free one is handed back)
        last = 0;
        if (!press?.on) { unrig(cur); cur = null; }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };
    /** The rig for a title: the live one if it is still springing, else a fresh one (any other is dropped home). */
    const rigFor = (h2: HTMLElement) => {
      if (cur?.h2 === h2) return cur;
      if (cur) { unrig(cur); cur = null; }
      cur = rig(h2);
      return cur;
    };

    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || calm()) return;
      const h2 = titleAt(e.target);
      if (h2 && !h2.hasAttribute("data-el-grab")) h2.setAttribute("data-el-grab", ""); // the grab cursor, only where the effect will run
    };
    const down = (e: PointerEvent) => {
      if (press || e.button !== 0 || e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || calm()) return;
      const h2 = titleAt(e.target);
      if (!h2) return;
      press = { id: e.pointerId, h2, x0: e.clientX, y0: e.clientY, touch: e.pointerType === "touch", on: false, gx: e.clientX + scrollX };
    };
    const move = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const dx = e.clientX - press.x0, dy = e.clientY - press.y0;
      if (!press.on) {
        const go = press.touch ? touchIntent(dx, dy) : Math.hypot(dx, dy) > 4 ? "drag" : "";
        if (go === "scroll") { press = null; return; }
        if (go !== "drag") return;
        const r = rigFor(press.h2);
        if (!r) { press = null; return; }
        press.on = true;
        root.setAttribute("data-el-drag", "");
        getSelection()?.removeAllRanges(); // the 4px before the grab may have started a text selection
      }
      if (cur) { pull(cur.ls, dx, dy, press.gx, cur.fs); wake(); }
    };
    const up = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const p = press;
      press = null;
      root.removeAttribute("data-el-drag");
      if (p.on) { if (cur) { release(cur.ls); wake(); } return; }
      if (e.type !== "pointerup" || Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 6) return;
      // a tap: a hop runs through the word from the letter under it
      const r = rigFor(p.h2);
      if (!r) return;
      hopFrom(r.ls, nearest(r.ls, p.gx), performance.now());
      wake();
    };
    const noSelect = (e: Event) => { if (press?.on) e.preventDefault(); };

    document.addEventListener("pointerover", over, { passive: true });
    document.addEventListener("pointerdown", down, { passive: true });
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerup", up, { passive: true });
    addEventListener("pointercancel", up, { passive: true });
    document.addEventListener("selectstart", noSelect);
    return () => {
      cancelAnimationFrame(raf);
      if (cur) unrig(cur);
      root.removeAttribute("data-el-drag");
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      document.removeEventListener("selectstart", noSelect);
    };
  }, []);
  return null;
}

import { useSyncExternalStore } from "react";
import { play } from "../agent/sfx";
import { calm, reveal, spotOf } from "../agent/visible";
import { ARROW, setPointer } from "./pointer";

/** Wingsuit's flight engine: a clear-glass clone of the visitor's pointer splits off it, does RAG's work on the page and
 *  flies back. The visitor keeps their own pointer throughout; only its outline changes (./pointer).
 *  Every place is a function read again each frame, so a scrolled page or a moved window carries the clone, highlights
 *  and notes with it. When what a clone works on goes away, or the visitor takes over, everything in flight stops at
 *  once (`Halt`) and the clone goes home. One clock runs it all, scaled by the visitor's speed, and it rests when
 *  nothing is out. Reduced motion and performance mode (`calm`): nothing flies, controls get an outline instead.
 *  The drawing is only a picture: the caller does the real click and checks its effect (../agent/outcome). */

/** Why a flight stopped before it was done, worded for RAG ("the visitor closed it"). */
export class Halt extends Error {}
type Pt = { x: number; y: number };
type Place = () => Pt;
type Box = { x: number; y: number; w: number; h: number; r: number };

/* ---- settings, remembered per browser ---- */
const KEY = "rithvik-wingsuit", SPEED_KEY = "rithvik-wingsuit-speed";
export const SPEED_MIN = 0.25, SPEED_MAX = 5;
const subs = new Set<() => void>();
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } };
const stored = (k: string) => { try { return typeof window === "undefined" ? null : localStorage.getItem(k); } catch { return null; } };
let on: boolean | null = null, speed = 0, ready = false;

/** On unless the visitor turned it off. On is also their yes to RAG acting on the page; off, what RAG proposes in typed
 *  chat waits for a click (an explicit command, or voice mode, still runs, without the clone). */
export const wingOn = (): boolean => (on ??= stored(KEY) !== "0");
export function setWing(v: boolean) { on = v; store(KEY, v ? "1" : "0"); if (!v) halt("Wingsuit was turned off"); outline(); subs.forEach((f) => f()); }
/** How fast the clone moves: 1 is normal. */
export const wingSpeed = (): number => (speed ||= Math.min(SPEED_MAX, Math.max(SPEED_MIN, Number(stored(SPEED_KEY)) || 1)));
export function setWingSpeed(v: number) { speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, v || 1)); store(SPEED_KEY, String(speed)); subs.forEach((f) => f()); }
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useWing = () => useSyncExternalStore(sub, wingOn, () => true);
export const useWingSpeed = () => useSyncExternalStore(sub, wingSpeed, () => 1);
/** The outline on the visitor's pointer shows only while RAG is around (its chat is open or voice mode is on). */
export function setReady(v: boolean) { ready = v; outline(); }
const outline = () => setPointer(!wingOn() || (!ready && !wings.size) ? "off" : wings.size || (busy && calm()) ? "away" : "ready");
/** Whether anything flies right now. */
const flies = () => wingOn() && !calm();

/* ---- one clock ---- */
type Run = { t: number; T: number; f: (k: number) => void; done: () => void; fail: (e: Halt) => void };
const runs = new Set<Run>(), follow = new Set<() => void>(), wings = new Set<Wing>();
const marks = new Set<() => void>(); // removes one highlight
const held = new Map<Element, { find?: () => Element | null; n: number }>(); // what the work in flight depends on
let raf = 0, last = 0, busy = false;
const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
function tick(now: number) {
  raf = 0;
  for (const el of held.keys()) if (!shown(el)) { halt("the visitor closed it, or it is no longer on the page"); break; }
  const dt = Math.min(50, Math.max(0, now - last)) * wingSpeed();
  last = now;
  for (const r of [...runs]) { r.t += dt; const k = Math.min(1, r.t / r.T); r.f(k); if (k === 1) { runs.delete(r); r.done(); } }
  wings.forEach((w) => w.draw());
  follow.forEach((f) => f());
  if (runs.size || wings.size || follow.size) raf = requestAnimationFrame(tick);
}
/** Animates 0 → 1 over `T` ms at speed 1; rejects with the Halt that stopped it. A hidden tab has no frames: it jumps. */
function run(T: number, f: (k: number) => void = () => {}): Promise<void> {
  if (document.hidden) { f(1); return Promise.resolve(); }
  return new Promise((done, fail) => { runs.add({ t: 0, T, f, done, fail }); wake(); });
}
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (k: number) => 1 - (1 - k) ** 3, inout = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2), back = (k: number) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
const quiet = (p: Promise<unknown>) => void p.catch(() => { /* the flow it belongs to reports the halt */ });

/** On the page and not hidden (a closed window leaves the page; a tab panel is hidden). */
const shown = (el: Element) => el.isConnected && el.checkVisibility({ visibilityProperty: true });
/** What the work in flight is using, and whether it is waiting for the visitor to do their part. */
export const inUse = () => [...held.keys()];
export const waiting = () => noteStop !== null;
/** Marks what the current work depends on; returns the release. */
function hold(el: Element): () => void {
  const h = held.get(el) ?? { n: 0 };
  h.n++; held.set(el, h);
  return () => { if (--h.n <= 0) held.delete(el); };
}

/** Stops everything in flight: highlights and notes go, clones let go of their targets and fly home. */
export function halt(why: string) {
  if (!runs.size && !wings.size && !marks.size && !noteStop) return;
  const e = new Halt(why);
  held.clear();
  for (const w of wings) w.freeze();
  [...marks].forEach((m) => m());
  const all = [...runs];
  runs.clear();
  all.forEach((r) => r.fail(e));
  noteStop?.(e);
  goHome(0);
}

/* ---- places, in viewport pixels ---- */
const mouse: Pt = { x: -1, y: -1 };
if (typeof window !== "undefined") addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { mouse.x = e.clientX; mouse.y = e.clientY; } }, { passive: true });
/** The visitor's pointer; without one (touch, or not seen yet) RAG's own bar. */
const home: Place = () => {
  if (mouse.x >= 0 && matchMedia("(hover: hover)").matches) return { ...mouse };
  const r = document.querySelector(".agent-bar")?.getBoundingClientRect();
  return r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: innerWidth / 2, y: innerHeight - 60 };
};
/** What holds `el` on this page: itself, or its frame when it sits inside the resume's own document. */
const hostOf = (el: Element): Element => (el.ownerDocument === document ? el : el.ownerDocument.defaultView?.frameElement ?? el);
/** Where `el` is on screen, its frame's place and zoom included. */
function rectOf(el: Element) {
  const r = el.getBoundingClientRect(), f = hostOf(el);
  if (f === el) return r;
  const o = f.getBoundingClientRect(), k = o.width / (f as HTMLElement).offsetWidth || 1;
  return new DOMRect(o.left + r.left * k, o.top + r.top * k, r.width * k, r.height * k);
}
/** A point on `el` as shares of its size. Large targets are pointed at near their start, like a hand would. */
export const on_ = (el: Element, fx = 0.5, fy = 0.5): Place => () => { const r = rectOf(el); return { x: r.left + Math.min(r.width * fx, fx === 0.5 ? 140 : Infinity), y: r.top + Math.min(r.height * fy, fy === 0.5 ? 60 : Infinity) }; };

let page: HTMLElement | null = null, fixed: HTMLElement | null = null, under: HTMLElement | null = null;
/** The drawing layers, made on first use: over the page, over the screen, and the page's highlights below the windows. */
function layers() {
  if (!page?.isConnected || !fixed?.isConnected || !under?.isConnected) {
    [page, fixed, under] = ["page", "fixed", "under"].map((k) => { const d = document.createElement("div"); d.className = `ws-layer ${k}`; d.setAttribute("aria-hidden", "true"); document.body.append(d); return d; });
    fixed.removeAttribute("aria-hidden"); // notes live here and are read out
  }
  return { page: page!, fixed: fixed!, under: under! };
}
/** Whether `el` scrolls with the page, rather than sitting in a floating window, the dock or the sticky header. */
function scrolls(el: Element | null): boolean {
  for (let e = el; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === "fixed" || p === "sticky") return false; }
  return !!el;
}

/* ---- the clone ---- */
const NS = "http://www.w3.org/2000/svg";
let made = 0;
/** The visitor's arrow, line for line, but see-through. */
function glass(): HTMLElement {
  const n = ++made, e = document.createElement("div");
  e.className = "ws ws-clone";
  e.innerHTML = `<div class="ws-lens"></div><svg><defs><linearGradient id="ws-g${n}" x1="0" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".5" stop-color="var(--ws-a)" stop-opacity=".06"/><stop offset="1" stop-color="var(--ws-a)" stop-opacity=".24"/></linearGradient>
<mask id="ws-m${n}" maskUnits="userSpaceOnUse" x="-2" y="-2" width="32" height="32"><rect x="-2" y="-2" width="32" height="32" fill="#fff"/><path d="${ARROW}" fill="#000" stroke="#000" stroke-width="2.6" stroke-linejoin="round"/></mask></defs>
<g transform="translate(2 2)" stroke-linejoin="round"><path d="${ARROW}" fill="none" stroke="var(--ws-a)" stroke-width="5.4" mask="url(#ws-m${n})"/><path d="${ARROW}" fill="url(#ws-g${n})" stroke="#fff" stroke-opacity=".6" stroke-width="1.1"/></g></svg>`;
  const lens = e.firstElementChild as HTMLElement;
  const cut = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${NS}" width="32" height="32"><path transform="translate(2 2)" d="${ARROW}" stroke="#000" stroke-width="2.6" stroke-linejoin="round"/></svg>`)}")`;
  lens.style.maskImage = lens.style.webkitMaskImage = cut;
  return e;
}

const TRAIL = 10;
/** One clone. `at` is where it rests; `mix` overrides it during a flight. */
export class Wing {
  private el = glass();
  private air = document.createElementNS(NS, "svg");
  private lines: SVGLineElement[];
  private o = 0;
  private at: Place = home;
  private mix: Place | null = null;
  private seen: Pt | null = null;
  private hist: Pt[] = []; // in page pixels, so scrolling doesn't smear the trail
  private inPage = false;
  /** Several clones leave in a fan: the angle this one adds. */
  spread = 0;
  constructor() {
    this.air.setAttribute("class", "ws ws-air");
    this.air.innerHTML = "<line></line>".repeat(TRAIL * 2);
    this.lines = [...this.air.children] as SVGLineElement[];
    this.mount(false);
    wings.add(this);
    outline();
    wake();
  }
  get p(): Pt { return this.mix ? this.mix() : this.at(); }
  /** Moves the drawing to the layer its target lives in. */
  private mount(inPage: boolean) {
    const l = layers();
    if (inPage) l.page.style.height = `${document.documentElement.scrollHeight}px`; // clips the clone, so it can't grow the page
    this.inPage = inPage;
    (inPage ? l.page : l.fixed).append(this.air, this.el);
  }
  private fly(to: Place, T?: number, ease = inout, bow = 0.12): Promise<void> {
    const from = this.at, a = from(), b = to(), d = Math.hypot(b.x - a.x, b.y - a.y), B = Math.min(54, d * bow) * (b.x > a.x ? 1 : -1);
    let e = 0;
    this.mix = () => { const p = from(), q = to(); return { x: lerp(p.x, q.x, e), y: lerp(p.y, q.y, e) - Math.sin(e * Math.PI) * B }; };
    if (d > 300) play("whoosh");
    return run(T ?? 170 + d * 0.36, (k) => { e = ease(k); }).then(() => { this.at = to; this.mix = null; });
  }
  /** Flies to a place on `el` (splitting off the visitor's pointer first if it hasn't yet). */
  async go(el: Element, to: Place = on_(el), T?: number) {
    this.mount(scrolls(hostOf(el)));
    if (!this.o) {
      const s = home(), b = to(), a = Math.atan2(b.y - s.y, b.x - s.x) + this.spread;
      this.at = () => s;
      quiet(run(120, (k) => { this.o = k; }));
      await this.fly(() => ({ x: s.x + Math.cos(a) * 44, y: s.y + Math.sin(a) * 44 }), 270, out, 0);
    }
    await this.fly(to, T);
  }
  /** Follows a moving place at once (the end of a text being typed). */
  ride(to: Place) { quiet(this.fly(to, 150, out, 0)); }
  /** Lets go of its target and stays where it was last drawn. */
  freeze() { const p = this.seen ?? home(); this.at = () => p; this.mix = null; this.o = 1; }
  /** Flies back into the visitor's pointer, wherever it is by then. */
  async home() {
    const a = this.p, h = home(), T = Math.min(900, 260 + Math.hypot(h.x - a.x, h.y - a.y) * 0.32);
    this.mount(false);
    try { await Promise.all([this.fly(home, T, (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2), 0.14), run(T, (k) => { this.o = 1 - Math.max(0, (k - 0.82) / 0.18); })]); } catch { /* halted on the way: it just goes */ }
    this.el.remove(); this.air.remove();
    wings.delete(this);
    outline();
  }
  draw() {
    const p = (this.seen = this.p), dx = this.inPage ? scrollX : 0, dy = this.inPage ? scrollY : 0;
    this.el.style.opacity = String(this.o);
    this.el.style.transform = `translate(${p.x + dx}px,${p.y + dy}px)`;
    this.hist.unshift({ x: p.x + scrollX, y: p.y + scrollY });
    this.hist.length = Math.min(this.hist.length, TRAIL + 1);
    const ox = this.inPage ? 0 : -scrollX, oy = this.inPage ? 0 : -scrollY;
    this.lines.forEach((l, i) => { // two thin trails, from the arrow's two rear corners
      const j = i >> 1, a = this.hist[j], b = this.hist[j + 1], tx = (i % 2 ? 13 : 0) + ox, ty = (i % 2 ? 14 : 18) + oy;
      if (!a || !b) { l.setAttribute("opacity", "0"); return; }
      const len = Math.hypot(a.x - b.x, a.y - b.y);
      l.setAttribute("opacity", String(Math.min(1, len / 7) * (1 - j / TRAIL) * 0.45 * this.o));
      if (len < 0.5) return;
      l.setAttribute("x1", String(a.x + tx)); l.setAttribute("y1", String(a.y + ty)); l.setAttribute("x2", String(b.x + tx)); l.setAttribute("y2", String(b.y + ty));
      l.setAttribute("stroke-width", String(1.2 - j * 0.08));
    });
  }
}

let lead: Wing | null = null, homeT: ReturnType<typeof setTimeout> | undefined;
/** The clone doing the work, or null when nothing flies. It stays out between actions and goes home a beat after the last. */
function wing(): Wing | null { clearTimeout(homeT); return flies() ? (lead ??= new Wing()) : null; }
/** Sends every clone home after `ms` without new work. */
export function goHome(ms = 700) {
  clearTimeout(homeT);
  homeT = setTimeout(() => { lead = null; wings.forEach((w) => void w.home()); }, ms);
}
/** Drops whatever is in flight without a reason to report (a tour moved on). */
export const hideClone = () => goHome(0);
/** While reduced motion hides the clone, the dashed outline still says RAG is working. */
export function setBusy(v: boolean) { busy = v; outline(); }

/** The ripple where a click lands. */
function tap(p: Pt) {
  const e = document.createElement("div");
  e.className = "ws ws-tap";
  layers().fixed.append(e);
  void e.animate([{ transform: `translate(${p.x}px,${p.y}px) scale(.15)`, opacity: 0.9 }, { transform: `translate(${p.x}px,${p.y}px) scale(.7)`, opacity: 0 }], { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" }).finished.catch(() => {}).then(() => e.remove());
}

/* ---- what a clone can do ---- */
/** Shows a click on `el`, then runs `act` (the real one). The page scrolls to it first when it is out of sight. A target
 *  that can't be seen even then is acted on without the show. */
export async function press(el: Element, act: () => void, alive: () => boolean = () => true): Promise<void> {
  const free = hold(el);
  try {
    if (!spotOf(el)) await reveal(el);
    const w = alive() && spotOf(el) ? wing() : null;
    if (w) { await w.go(el); play("click"); tap(w.p); await run(120); }
    else if (alive() && wingOn() && spotOf(el)) { const off = frame(el); setTimeout(off, 700); }
  } finally { free(); } // from here on its own click may close it
  if (!alive()) { goHome(0); return; }
  act();
  play("landed");
  goHome();
}
/** Rests the clone on `el` without a click. `beside`: on its lower right edge, clear of the words, for as long as a walk
 *  talks about it (the walk sends it home). */
export async function rest(el: Element, beside = false): Promise<void> {
  const host = hostOf(el), win = host.closest("[data-win]"), edge = on_(el, 0.97, 0.9);
  /** Kept inside the window: a long line of code reaches past its edge. */
  const at: Place = () => { const p = edge(), w = win?.getBoundingClientRect(); return w ? { x: Math.min(p.x, w.right - 40), y: Math.min(p.y, w.bottom - 100) } : p; };
  if (!spotOf(host)) await reveal(host);
  if (spotOf(host)) await wing()?.go(el, beside ? at : undefined);
  goHome(beside ? 20_000 : undefined);
}

/** Types into a field in front of the visitor: the clone rides the end of the text. Focus is never taken. */
export async function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): Promise<void> {
  await press(field, () => {});
  const free = hold(field), set = Object.getOwnPropertyDescriptor(field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!;
  const put = (v: string) => { set.call(field, v); field.dispatchEvent(new Event("input", { bubbles: true })); field.scrollTop = field.scrollHeight; };
  const w = wing(), end = textEnd(field), caret = document.createElement("div");
  caret.className = "ws ws-caret";
  const show = () => { const p = end.at(); caret.style.transform = `translate(${p.x}px,${p.y}px)`; };
  if (w) { layers().fixed.append(caret); follow.add(show); w.ride(() => { const p = end.at(); return { x: p.x + 5, y: p.y + 15 }; }); }
  try {
    let n = 0; // an input event per change only, not per frame
    if (w) await run(Math.min(4500, 200 + text.length * 14), (k) => { const m = Math.round(text.length * k); if (m !== n) { n = m; put(text.slice(0, m)); } });
    put(text);
  } finally { free(); follow.delete(show); caret.remove(); end.done(); goHome(); }
}
/** Where a field's text ends, from a hidden copy with the same type and width. */
function textEnd(f: HTMLElement & { value: string }): { at: Place; done: () => void } {
  const g = getComputedStyle(f), m = document.createElement("div"), mark = document.createElement("span");
  m.style.cssText = `position:fixed;left:-9999px;top:0;visibility:hidden;box-sizing:border-box;width:${f.offsetWidth}px;padding:${g.padding};border:${g.borderWidth} solid;font:${g.font};letter-spacing:${g.letterSpacing};white-space:${f instanceof HTMLTextAreaElement ? "pre-wrap" : "pre"};overflow-wrap:break-word`;
  mark.textContent = "\u200b";
  document.body.append(m);
  return {
    at: () => { m.textContent = f.value; m.append(mark); const a = mark.getBoundingClientRect(), b = m.getBoundingClientRect(), q = f.getBoundingClientRect(); return { x: Math.min(q.right - 14, q.left + a.left - b.left), y: q.top + a.top - b.top - f.scrollTop }; },
    done: () => m.remove(),
  };
}

/** Moves a slider while the clone holds it: `put` applies a share of the way from the old value to the new. */
export async function slide(el: Element, share: () => number, put: (k: number) => void): Promise<void> {
  const free = hold(el);
  try {
    if (!spotOf(el)) await reveal(el);
    const w = spotOf(el) ? wing() : null;
    if (w) { await w.go(el, () => { const r = el.getBoundingClientRect(); return { x: r.left + r.width * (0.02 + 0.96 * share()), y: r.top + r.height / 2 }; }); play("click"); await run(420, (k) => put(inout(k))); }
    else put(1);
  } finally { free(); goHome(); }
}

/* ---- highlights ---- */
const paintBox = (e: HTMLElement, q: Box, o: Pt) => { e.style.transform = `translate(${q.x - o.x}px,${q.y - o.y}px)`; e.style.width = `${Math.max(0, q.w)}px`; e.style.height = `${q.h}px`; e.style.borderRadius = `${q.r}px`; };
/** Adds a highlight that follows `box` every frame, inside the window it marks (so another window covers it, and closing
 *  the window takes it along), else in the page. Returns the removal. */
function mark(el: Element, cls: string, box: () => Box | null): () => void {
  const e = document.createElement("div"), win = el.closest<HTMLElement>("[data-win]"), stuck = !win && !scrolls(el);
  e.className = `ws ws-mark ${cls}`;
  const l = layers();
  if (!win && !stuck) l.under.style.height = `${document.documentElement.scrollHeight}px`;
  (win ?? (stuck ? l.fixed : l.under)).append(e);
  const free = hold(el);
  const show = () => {
    const q = box();
    e.classList.toggle("out", !q || (!!win && clipped(el, win)));
    if (!q) return;
    const o = win ? (() => { const r = win.getBoundingClientRect(); return { x: r.left + win.clientLeft, y: r.top + win.clientTop }; })() : stuck ? { x: 0, y: 0 } : { x: -scrollX, y: -scrollY };
    paintBox(e, q, o);
  };
  const drop = () => { if (!marks.delete(drop)) return; follow.delete(show); free(); e.classList.add("out"); setTimeout(() => e.remove(), 200); };
  marks.add(drop); follow.add(show); show(); wake();
  return drop;
}
/** True when a window's own scrolling has moved `el` out of its visible part. */
function clipped(el: Element, win: Element): boolean {
  for (let s = el.parentElement; s && s !== win; s = s.parentElement) if (s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY)) {
    const a = el.getBoundingClientRect(), b = s.getBoundingClientRect();
    return a.bottom < b.top + 6 || a.top > b.bottom - 6;
  }
  return false;
}
const boxOf = (el: Element, pad: number): Box => { const r = el.getBoundingClientRect(), c = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; return { x: r.left - pad, y: r.top - pad, w: r.width + 2 * pad, h: r.height + 2 * pad, r: c + pad }; };
/** A plain outline, no flight. */
const frame = (el: Element) => mark(el, "", () => boxOf(el, 4));

/** Points a control out: a drop leaves the clone's tip and wraps it. Resolves once it is attached, with its removal. */
export async function encircle(el: Element, w: Wing | null = wing()): Promise<() => void> {
  if (!spotOf(el)) await reveal(el);
  if (!w || !spotOf(el)) return frame(el);
  const free = hold(el);
  try {
    await w.go(el, on_(el, 0.86, 0.8));
    let k = 0, pad = 4;
    const drop = mark(el, "", () => { const p = w.p, b = boxOf(el, pad); return { x: lerp(p.x - 5, b.x, k), y: lerp(p.y - 5, b.y, k), w: lerp(10, b.w, k), h: lerp(10, b.h, k), r: Math.max(0, lerp(5, b.r, k)) }; });
    await run(430, (t) => { k = back(t); });
    quiet(run(760, (t) => { pad = 4 + 3.5 * Math.sin(t * Math.PI * 2) ** 2 * (1 - t * 0.4); }));
    return drop;
  } finally { free(); goHome(1200); }
}
/** Points out up to four separate things at once, each with its own clone. */
export async function encircleAll(els: Element[]): Promise<() => void> {
  const few = els.slice(0, 4);
  if (few.length < 2 || !flies()) { const d = await Promise.all(few.map((el) => encircle(el, null))); return () => d.forEach((f) => f()); }
  const drops = await Promise.all(few.map((el, i) => { const w = i ? new Wing() : wing()!; w.spread = (i - (few.length - 1) / 2) * 0.7; return encircle(el, w); }));
  return () => drops.forEach((f) => f());
}

type Line = { x: number; y: number; w: number; h: number };
/** The lines a range of text takes up, in viewport pixels (a frame's own offset added for text inside the resume). */
function linesOf(r: Range): Line[] {
  const f = r.startContainer.ownerDocument?.defaultView?.frameElement, o = f?.getBoundingClientRect(), k = f && o ? o.width / (f as HTMLElement).offsetWidth || 1 : 1, L: { l: number; r: number; t: number; b: number }[] = [];
  for (const q of r.getClientRects()) {
    if (q.width < 1) continue;
    const n = L.at(-1);
    if (n && Math.abs(n.t - q.top) < 5) { n.r = Math.max(n.r, q.right); n.b = Math.max(n.b, q.bottom); } else L.push({ l: q.left, r: q.right, t: q.top, b: q.bottom });
  }
  return L.map((q) => ({ x: (o?.left ?? 0) + q.l * k - 2, y: (o?.top ?? 0) + q.t * k - 1, w: (q.r - q.l) * k + 4, h: (q.b - q.t) * k + 2 }));
}
/** Sweeps a see-through marker along `range`, line by line, the clone riding its end. Resolves with the removal. */
export async function highlight(range: Range): Promise<() => void> {
  const doc = range.startContainer.ownerDocument!, el = (doc.defaultView?.frameElement ?? (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)) as Element;
  if (doc === document && !spotOf(el)) await reveal(el);
  const w = wing(), n = Math.min(12, linesOf(range).length), drops: (() => void)[] = [], free = hold(el);
  try {
    for (let i = 0; i < n; i++) {
      let k = w ? 0 : 1;
      const line = () => linesOf(range)[i] ?? null, end: Place = () => { const q = line(); return q ? { x: q.x + q.w * k, y: q.y + q.h - 5 } : home(); };
      if (w) await w.go(el, end, i ? 150 : undefined);
      drops.push(mark(el, "text", () => { const q = line(); return q && { ...q, w: q.w * k, r: 3 }; }));
      if (w) await run(140 + (line()?.w ?? 0) * 1.05, (t) => { k = inout(t); });
    }
  } finally { free(); goHome(1200); }
  return () => drops.forEach((f) => f());
}

/* ---- the visitor's turn ---- */
let noteStop: ((e: Halt) => void) | null = null;
/** Waits beside `el` with a short note for something only the visitor can do. `ready` calls `ok` once they did it.
 *  Resolves true then, false on `no` or Esc. If the control is scrolled out of view, a button leads back to it. */
export async function yourTurn(el: Element, text: string, ready: (ok: () => void, signal: AbortSignal) => void, no = "Not now"): Promise<boolean> {
  if (!spotOf(el)) await reveal(el);
  const w = wing(), place = on_(el, 0.88), drop = w ? null : frame(el), free = hold(el);
  const note = document.createElement("div"), backTo = document.createElement("button"), c = new AbortController();
  note.className = "ws ws-note"; note.setAttribute("role", "status");
  const p = document.createElement("p"), b = document.createElement("button");
  p.textContent = text; b.type = "button"; b.textContent = no;
  note.append(p, b);
  backTo.type = "button"; backTo.className = "ws-back"; backTo.hidden = true;
  backTo.onclick = () => el.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" });
  try {
    await w?.go(el, place);
    clearTimeout(homeT); // it stays for as long as the visitor needs
    layers().fixed.append(note);
    document.body.append(backTo);
    const up = el.getBoundingClientRect().bottom + note.offsetHeight + 40 > innerHeight;
    const show = () => {
      const r = el.getBoundingClientRect(), q = place(), off = r.bottom < 0 ? -1 : r.top > innerHeight ? 1 : 0;
      note.style.transform = `translate(${Math.max(12, Math.min(document.documentElement.clientWidth - note.offsetWidth - 12, q.x + 20))}px,${up ? r.top - note.offsetHeight - 12 : w ? q.y + 22 : r.bottom + 10}px)`;
      backTo.hidden = !off;
      if (off) { backTo.textContent = off < 0 ? "↑ RAG is waiting for you" : "↓ RAG is waiting for you"; backTo.style.top = off < 0 ? "76px" : "auto"; backTo.style.bottom = off < 0 ? "auto" : "96px"; }
    };
    show(); follow.add(show); wake();
    try {
      return await new Promise<boolean>((done, fail) => {
        noteStop = fail;
        ready(() => done(true), c.signal);
        b.onclick = () => done(false);
        document.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); done(false); } }, { signal: c.signal, capture: true });
      });
    } finally { follow.delete(show); }
  } finally { noteStop = null; c.abort(); free(); drop?.(); note.remove(); backTo.remove(); goHome(300); }
}

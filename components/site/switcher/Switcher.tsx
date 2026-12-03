"use client";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { useDesign } from "../DesignProvider";
import { useSite } from "../SiteProvider";
import StatusDot from "../StatusDot";
import { STEP, chipLeft, clamp, fitPitch, gapOf, indexAt, pitchOf, restIndex, stripeX, wheelState, wheelTick, type WheelState } from "./strip";
import "./switcher.css";

const UI = 'var(--font-geist-sans, system-ui), system-ui, -apple-system, "Segoe UI", sans-serif'; // palettes have no display face
const NUDGE_KEY = "rithvik-sw-seen";

/** One look as the picker draws it: ground, ink, accent, second colour and display face. */
type Look = { id: string; name: string; mood: string; design: boolean; g: string; f: string; a: string; s: string; font: string };
/** The strip's geometry in client px, read once per hover, press, open or resize: left edge, top, bottom, width,
 *  stripe pitch, and the capsule's ends relative to the strip (the peek chip stays between them). */
type Geo = { x: number; y0: number; y1: number; w: number; p: number; l: number; r: number };
type St = {
  open: boolean; applied: number; cur: number; hot: number;
  pending: number | null; pendAt: number; // a scripted glide's target; where the window rests on the way is not a pick
  want: string | null; wantAt: number; // the look this picker last asked for, so its own landing is not read as an external switch
  scrub: boolean; sid: number | null; relI: number; relT: number; // strip skimming
  touching: boolean; moving: boolean; quietT: number; liftT: number; stepAt: number; wheel: WheelState;
  rc: Geo | null; refocus: boolean; outId: number | null; outX: number; outY: number;
  looks: Look[]; nd: number; current: string; setDesign: (id: string, from?: [number, number], opts?: { instant?: boolean; silent?: boolean }) => void;
};

const kind = (L: Look) => (L.design ? "design" : "palette");
const calm = () => document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const focusOn = (el: HTMLElement | null | undefined) => el?.focus({ preventScroll: true });
const inside = (r: DOMRect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/** Writes a look's tokens onto an element (the peek chip); the CSS derives the rest. */
function wear(el: HTMLElement, L: Look) {
  const s = el.style;
  s.setProperty("--sw-g", L.g); s.setProperty("--sw-f", L.f); s.setProperty("--sw-a", L.a); s.setProperty("--sw-s", L.s); s.setProperty("--sw-df", L.font);
}
/** The same tokens as a style object, for elements React draws. */
const tokens = (L: Look) => ({ "--sw-g": L.g, "--sw-f": L.f, "--sw-a": L.a, "--sw-s": L.s, "--sw-df": L.font }) as CSSProperties;

/** The look picker, bottom-left, in one fixed dark finish (no blur, no springs, no rAF). Collapsed it is one pill
 *  wearing the current look; a tap opens a window of native scroll-snapping pills (swipe for a closer look at each)
 *  over a capsule: status lamp | one two-tone stripe per look, designs then palettes | performance switch (skim it to
 *  find any look fast). A pill applies only once the window rests with no finger on it; scripted glides (strip, keys,
 *  wheel, a switch made elsewhere) are not re-read as swipes. Picks switch instantly and quietly: the view-transition
 *  sweep and the toast would fire on every swipe. */
export default function Switcher() {
  const { entries, current, setDesign } = useDesign();
  const { lite, setLite, toast } = useSite();
  const uid = useId();

  const looks = useMemo<Look[]>(() => entries.map((e) => e.kind === "design"
    ? { id: e.id, name: e.meta.name, mood: e.meta.mood, design: true, g: e.meta.swatch[0], f: e.meta.swatch[1], a: e.meta.swatch[2], s: e.meta.swatch[3], font: e.meta.cardFont }
    : { id: e.id, name: e.name.replace(/\s*\(.*\)$/, ""), mood: "Palette", design: false, g: e.swatch[0], f: e.swatch[1], a: e.swatch[2], s: e.swatch[2], font: UI }), [entries]);
  const n = looks.length, nd = looks.filter((l) => l.design).length;
  const curIdx = Math.max(0, looks.findIndex((l) => l.id === current));

  const [open, setOpen] = useState(false);
  // The nudge: once per tab, a few seconds in, a chip beside the collapsed pill; never again after the picker was opened.
  const [nudge, setNudge] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const curRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const winRef = useRef<HTMLDivElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const chipNameRef = useRef<HTMLElement>(null);
  const chipKindRef = useRef<HTMLSpanElement>(null);
  const pills = useRef<(HTMLDivElement | null)[]>([]);
  const bars = useRef<(HTMLButtonElement | null)[]>([]);
  // Mutable state for the once-bound listeners (never read during render).
  const s = useRef<St>({
    open: false, applied: curIdx, cur: -1, hot: -1, pending: null, pendAt: 0, want: null, wantAt: 0,
    scrub: false, sid: null, relI: -1, relT: 0, touching: false, moving: false, quietT: 0, liftT: 0, stepAt: 0, wheel: wheelState(),
    rc: null, refocus: false, outId: null, outX: 0, outY: 0, looks, nd, current, setDesign,
  });
  useEffect(() => { Object.assign(s.current, { looks, nd, current, setDesign }); });

  /** Shows pill i as the centred one (full size, the sweep's origin); the others fall back. */
  function center(i: number) {
    const st = s.current, p = pills.current[i];
    if (i === st.cur || !p) return;
    const was = pills.current[st.cur];
    if (was) { was.removeAttribute("data-on"); was.classList.remove("sw-origin"); }
    st.cur = i;
    p.setAttribute("data-on", ""); // attributes React does not own, so a re-render leaves them alone
    p.classList.add("sw-origin");
    winRef.current?.setAttribute("aria-activedescendant", p.id);
  }

  /** Scrolls the pill window to look i. A hop of a few pills glides; a long jump, performance mode and reduced motion cut. */
  function go(i: number, smooth: boolean) {
    const st = s.current, win = winRef.current;
    if (!win) return;
    const glide = smooth && !calm() && typeof IntersectionObserver === "function" && st.cur >= 0 && i !== st.cur && Math.abs(i - st.cur) <= 4
      && Math.abs(win.scrollTop - i * STEP) >= 1; // already there: nothing would scroll, so nothing would end the glide
    st.pending = glide ? i : null;
    st.pendAt = Date.now();
    win.scrollTo({ top: i * STEP, behavior: glide ? "smooth" : "auto" });
    if (!glide) center(i); // a cut lands at once; a glide is shown pill by pill by the observer
  }

  /** The page wears look i now: instantly and without a toast, so swiping through pills never starts a sweep. */
  function apply(i: number) {
    const st = s.current, L = st.looks[i];
    if (!L) return;
    st.applied = i;
    st.want = L.id === st.current ? null : L.id; st.wantAt = Date.now(); // back to the look on screen: nothing will land
    st.setDesign(L.id, undefined, { instant: true, silent: true });
  }

  /** The window has come to rest with no finger on it. After a swipe the pill at the centre becomes the look; after a
   *  scripted glide the look was applied already, so rest only ends the glide. */
  function land() {
    const st = s.current, win = winRef.current;
    if (!st.open || st.touching || st.moving || !win) return;
    const i = restIndex(win.scrollTop, st.looks.length);
    center(i);
    if (st.pending !== null) { if (i === st.pending || Date.now() - st.pendAt > 1500) st.pending = null; return; } // a dropped glide cannot hold it forever
    if (i !== st.applied) apply(i);
  }

  /** The one way the strip, a key, the wheel or a tap chooses a look: the page wears it now and the pills follow. */
  function pick(to: number, smooth: boolean) {
    const st = s.current, i = clamp(to, 0, st.looks.length - 1);
    if (i !== st.applied) apply(i);
    if (st.open) go(i, smooth);
  }

  /** One look forward or back from wherever the pills are (or are heading). */
  function step(d: number) {
    const st = s.current;
    pick((st.open && st.pending === null && st.cur >= 0 ? st.cur : st.applied) + d, true);
  }

  /** The strip's geometry, read on demand and kept until the next hover, press, open or resize. */
  function geo(): Geo {
    const st = s.current, n = st.looks.length;
    if (!st.rc) {
      const r = rowRef.current?.getBoundingClientRect(), c = capRef.current?.getBoundingClientRect();
      if (r && r.width) st.rc = { x: r.left, y0: r.top, y1: r.bottom, w: r.width, p: pitchOf(r.width, n, st.nd), l: c ? c.left - r.left : 0, r: c ? c.right - r.left : r.width };
      else { const p = fitPitch(innerWidth - 24, n), w = n * p + gapOf(n, st.nd); st.rc = { x: 0, y0: 0, y1: 48, w, p, l: 0, r: w }; }
    }
    return st.rc;
  }

  /** The look under client x. */
  const idxAt = (x: number) => { const m = geo(), st = s.current; return indexAt(x - m.x, st.looks.length, st.nd, m.p); };

  /** Names look i in the peek chip and grows its stripe; -1 clears both. Runs when the index changes, not on every move. */
  function heat(i: number) {
    const st = s.current, chip = chipRef.current;
    if (i === st.hot || !chip) return;
    bars.current[st.hot]?.removeAttribute("data-hot");
    st.hot = i;
    const L = st.looks[i];
    if (!L) { chip.removeAttribute("data-on"); return; }
    const m = geo();
    bars.current[i]?.setAttribute("data-hot", "");
    wear(chip, L);
    chipNameRef.current!.textContent = L.name;
    chipKindRef.current!.textContent = kind(L);
    const cw = chip.offsetWidth; // one read per new look, not per move: a long palette name makes a wide chip
    chip.style.transform = `translateX(${chipLeft(stripeX(i, st.looks.length, st.nd, m.p), m.w, cw, m.l, m.r)}px)`;
    chip.setAttribute("data-on", "");
  }

  const barIdx = (el: EventTarget | null) => (el instanceof HTMLElement && el.classList.contains("sw-bar") ? Number(el.dataset.i) : -1);
  const focusBar = (i: number) => focusOn(bars.current[clamp(i, 0, s.current.looks.length - 1)]);

  /** Opens the picker on the look in use; the layout effect below scrolls to it and moves focus to the pills. */
  function openPicker() {
    const st = s.current;
    if (st.open) return;
    Object.assign(st, { open: true, rc: null, touching: false, moving: false });
    setOpen(true);
    setNudge(false);
    try { localStorage.setItem(NUDGE_KEY, "1"); } catch { /* not remembered */ }
  }

  /** Collapses the picker. `refocus` hands focus back to the collapsed pill (Esc, the collapse button); a tap outside keeps its own target. */
  function close(refocus: boolean) {
    const st = s.current;
    if (!st.open) return;
    Object.assign(st, { open: false, pending: null, scrub: false, sid: null, touching: false, refocus });
    clearTimeout(st.quietT); clearTimeout(st.liftT);
    heat(-1);
    setOpen(false);
  }

  // After the panel shows (or hides): land on the look in use and take focus, or give focus back to the collapsed pill.
  useLayoutEffect(() => {
    const st = s.current;
    if (open) { go(st.applied, false); focusOn(winRef.current); }
    else if (st.refocus) { st.refocus = false; focusOn(curRef.current); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- go only touches refs

  // Follow switches made elsewhere (T, the agent, data-theme-go, Undo): the open pills glide to the new look.
  useEffect(() => {
    const st = s.current, id = looks[curIdx]?.id;
    if (st.want) {
      if (id !== st.want && Date.now() - st.wantAt < 2000) return; // our own pick is still landing
      st.want = null;
    }
    if (curIdx === st.applied) return;
    st.applied = curIdx;
    if (st.open) go(curIdx, true);
  }, [curIdx]); // eslint-disable-line react-hooks/exhaustive-deps -- go only touches refs; looks is read for the id only

  // The look list changed (a palette added or removed): forget the old pills' marks and re-observe the new ones.
  useEffect(() => {
    const st = s.current, win = winRef.current;
    pills.current.length = looks.length;
    bars.current.length = looks.length;
    win?.querySelectorAll("[data-on]").forEach((p) => { p.removeAttribute("data-on"); p.classList.remove("sw-origin"); });
    st.cur = -1; st.hot = -1; st.rc = null;
    st.applied = Math.max(0, looks.findIndex((l) => l.id === current));
    chipRef.current?.removeAttribute("data-on");
    if (st.open) go(st.applied, false);
    if (!win || typeof IntersectionObserver !== "function") return;
    // which pill is centred: an observer on the window's centre line, never a per-frame scroll handler
    const io = new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting && s.current.open) center(Number((e.target as HTMLElement).dataset.i));
    }, { root: win, rootMargin: "-50% 0px -50% 0px" });
    pills.current.forEach((p) => { if (p) io.observe(p); });
    return () => io.disconnect();
  }, [looks]); // eslint-disable-line react-hooks/exhaustive-deps -- current is read once per new list; the rest are refs

  // The nudge, once per tab, never after an open.
  useEffect(() => {
    let seen = false;
    try { seen = localStorage.getItem(NUDGE_KEY) === "1" || sessionStorage.getItem(NUDGE_KEY) === "1"; } catch { /* storage blocked: still nudge */ }
    if (seen) return;
    const on = setTimeout(() => { if (!s.current.open) setNudge(true); try { sessionStorage.setItem(NUDGE_KEY, "1"); } catch { /* once per load then */ } }, 6000);
    const off = setTimeout(() => setNudge(false), 16000);
    return () => { clearTimeout(on); clearTimeout(off); };
  }, []);

  // The once-bound listeners: the pill window's rest, touch and wheel; the strip's skim; outside taps; resizes.
  useEffect(() => {
    const st = s.current, html = document.documentElement, win = winRef.current, row = rowRef.current;
    if (!win || !row) return; // fewer than two looks: nothing is drawn
    const hasEnd = "onscrollend" in win; // scrollend waits for the finger and the snap; without it, a short quiet spell stands in

    /* When the window is at rest: scrollend where the browser has it, else 120ms without a scroll event. The handler only
       flags and re-arms a timer; the backup timer also covers a scrollend that never comes. */
    const still = () => { clearTimeout(st.quietT); st.moving = false; land(); };
    const onScroll = () => { st.moving = true; clearTimeout(st.quietT); st.quietT = window.setTimeout(still, hasEnd ? 700 : 120); };
    // A finger on the pills holds every landing; lifting it lands at once if nothing scrolls on (it was already on a snap point).
    const onTouch = () => { st.touching = true; st.pending = null; clearTimeout(st.liftT); };
    const lift = (e: TouchEvent) => {
      if (e.touches.length) return;
      st.touching = false;
      clearTimeout(st.liftT);
      st.liftT = window.setTimeout(() => { if (!st.moving) land(); }, 90); // a snap that is still to run sends a scroll first
    };
    /* Wheel over the pills: one pill per mouse notch, one per trackpad flick (touch is left to native snapping). Every
       wheel event is cancelled, so the window never scrolls natively under a wheel and snap has nothing to fight. */
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || !e.cancelable) return; // a pinch-zoom, or a page scroll that drifted over the picker: not ours
      e.preventDefault();
      const now = Date.now();
      const d = wheelTick(st.wheel, { deltaMode: e.deltaMode, deltaY: e.deltaY, deltaX: e.deltaX, wheelDeltaY: (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY }, now, st.stepAt);
      if (d) { st.stepAt = now; step(d); }
    };
    const onWinDown = () => { st.pending = null; }; // a press takes over from any glide

    /* The strip: press and drag to skim, release to pick. It never scrolls, so a slip only changes which look is named. */
    const onEnter = () => { if (!st.scrub) st.rc = null; };
    const onDown = (e: PointerEvent) => {
      if (e.button || st.scrub) return; // other buttons, and a second finger while one is skimming
      st.rc = null; st.scrub = true; st.sid = e.pointerId;
      try { row.setPointerCapture(e.pointerId); } catch { /* capture is a nicety: the drag still works inside the strip */ }
      heat(idxAt(e.clientX));
      e.preventDefault(); // no text selection, no native drag
    };
    const onMove = (e: PointerEvent) => {
      if (st.scrub ? e.pointerId !== st.sid : e.pointerType !== "mouse") return;
      const m = geo();
      heat(st.scrub && (e.clientY < m.y0 - 56 || e.clientY > m.y1 + 56) ? -1 : idxAt(e.clientX)); // dragged well clear: letting go picks nothing
    };
    const release = (e: PointerEvent) => {
      if (!st.scrub || e.pointerId !== st.sid) return;
      const i = st.hot, up = e.type === "pointerup", m = geo();
      const over = e.clientX >= m.x && e.clientX <= m.x + m.w && e.clientY >= m.y0 && e.clientY <= m.y1;
      st.scrub = false; st.sid = null;
      if (!up || e.pointerType !== "mouse" || !over) heat(-1); // a mouse still over the strip keeps its chip; a finger does not
      if (up && i >= 0) { st.relI = i; st.relT = Date.now(); pick(i, true); }
    };
    const onLeave = () => { if (!st.scrub) heat(-1); };
    // a tapped stripe must not leave its chip up: only keyboard focus names it
    const keyFocus = (el: HTMLElement) => { try { return el.matches(":focus-visible"); } catch { return true; } }; // older engines: assume keyboard
    const onFocusIn = (e: FocusEvent) => { const i = barIdx(e.target); if (i >= 0 && !st.scrub && keyFocus(e.target as HTMLElement)) heat(i); };
    /* A click that lands on a stripe came without a captured press (assistive tech, or capture refused): pick it.
       A captured press clicks the strip itself, and its pick was made on release. */
    const onRowClick = (e: MouseEvent) => {
      const i = barIdx(e.target);
      if (i >= 0 && !st.scrub && !(i === st.relI && Date.now() - st.relT < 600)) pick(i, true);
    };

    /* A tap or click that both starts and ends outside the picker closes it. Pointer movement alone never does, and a
       press that turns into a page scroll is cancelled by the browser. Pointer events, not click: iOS sends no click for
       a tap on plain text. During a view transition every event lands on <html>, so those are placed by geometry. */
    const mine = (e: PointerEvent) => e.target === html
      ? !!panelRef.current && inside(panelRef.current.getBoundingClientRect(), e.clientX, e.clientY)
      : !!rootRef.current?.contains(e.target as Node);
    const onDocDown = (e: PointerEvent) => { st.outId = st.open && !mine(e) ? e.pointerId : null; st.outX = e.clientX; st.outY = e.clientY; };
    const onDocUp = (e: PointerEvent) => {
      const id = st.outId;
      st.outId = null;
      if (id === null || e.pointerId !== id || !st.open || mine(e)) return;
      if (Math.abs(e.clientX - st.outX) + Math.abs(e.clientY - st.outY) < 12) close(false); // a drag (text selection) is not a tap
    };
    const onDocCancel = () => { st.outId = null; };
    const onResize = () => { st.rc = null; };

    const on: [EventTarget, string, EventListener, AddEventListenerOptions | boolean | undefined][] = [
      [win, "scroll", onScroll, { passive: true }], [win, "scrollend", still, undefined],
      [win, "touchstart", onTouch, { passive: true }], [win, "touchend", lift as EventListener, { passive: true }], [win, "touchcancel", lift as EventListener, { passive: true }],
      [win, "wheel", onWheel as EventListener, { passive: false }], [win, "pointerdown", onWinDown, { passive: true }],
      [row, "pointerenter", onEnter, undefined], [row, "pointerdown", onDown as EventListener, undefined], [row, "pointermove", onMove as EventListener, undefined],
      [row, "pointerup", release as EventListener, undefined], [row, "pointercancel", release as EventListener, undefined],
      [row, "lostpointercapture", release as EventListener, undefined], // capture taken away mid-skim: picks nothing
      [row, "pointerleave", onLeave, undefined], [row, "focusin", onFocusIn as EventListener, undefined], [row, "focusout", onLeave, undefined],
      [row, "click", onRowClick as EventListener, undefined],
      [document, "pointerdown", onDocDown as EventListener, true], [document, "pointerup", onDocUp as EventListener, true], [document, "pointercancel", onDocCancel, true],
      [window, "resize", onResize, undefined],
    ];
    on.forEach(([t, type, fn, o]) => t.addEventListener(type, fn, o));
    return () => {
      on.forEach(([t, type, fn, o]) => t.removeEventListener(type, fn, o));
      clearTimeout(st.quietT); clearTimeout(st.liftT);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- handlers only touch refs and setters

  /** Keys inside the open picker: Up/Down/PageUp/PageDown step, Home/End jump on the window, Left/Right/Home/End walk
   *  the strip and Enter/Space pick there, Esc closes. (T is the site's own key: a switch it makes is followed above.) */
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const st = s.current, k = e.key, t = e.target as HTMLElement, last = st.looks.length - 1;
    if (e.metaKey || e.ctrlKey || e.altKey || !st.open) return;
    if (k === "Escape") { e.preventDefault(); close(true); return; }
    const d = k === "ArrowDown" || k === "PageDown" ? 1 : k === "ArrowUp" || k === "PageUp" ? -1 : 0, b = barIdx(t);
    if (d) {
      const now = Date.now();
      if (!e.repeat || now - st.stepAt >= 110) { st.stepAt = now; step(d); } // a held key walks, it does not race
    } else if (t === winRef.current) { // the window's own keys would scroll it natively; route them through a pick instead
      if (k === "Home") pick(0, false);
      else if (k === "End") pick(last, false);
      else if (k !== " " && k !== "Enter") return;
    } else if (b < 0) return;
    else if (k === "ArrowRight") focusBar(b + 1);
    else if (k === "ArrowLeft") focusBar(b - 1);
    else if (k === "Home") focusBar(0);
    else if (k === "End") focusBar(last);
    else if (k === "Enter" || k === " ") pick(b, true);
    else return;
    e.preventDefault();
  };

  if (n < 2) return null;
  const L = looks[curIdx];
  const gap = gapOf(n, nd) > 0;

  return (
    <div
      ref={rootRef}
      className="theme-dial-aside sw" // theme-dial-aside: its own view-transition layer (app/(v7)/core.css), so it stays live during a sweep
      data-open={open || undefined}
      onKeyDown={onKey}
    >
      <div className="sw-closed" hidden={open} data-nudge={nudge || undefined}>
        <button
          ref={curRef}
          type="button"
          className={`sw-cur sw-puck sw-origin${L.s === L.a ? " sw-one" : ""}`} // sw-puck: the agent's cursor; sw-origin: the sweep starts here
          style={tokens(L)}
          aria-expanded={open}
          aria-controls={`${uid}-panel`}
          aria-label={`Look: ${L.name}. Open the look picker`}
          onClick={openPicker}
        >
          <i /><i /><b>{L.name}</b>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5L6 4l3.5 3.5" /></svg>
        </button>
        {nudge && (
          <span className="sw-hint" role="status">
            <b>{n} looks</b><span className="sw-hint-k"> · tap here or press <kbd>T</kbd></span><span className="sw-hint-t"> · tap to swipe through</span>
          </span>
        )}
      </div>
      <div
        ref={panelRef}
        id={`${uid}-panel`}
        className="sw-panel"
        role="group"
        aria-label="Look picker"
        hidden={!open}
        style={{ "--sw-n": String(n), "--sw-nd": String(nd) } as CSSProperties} // the CSS fits the stripe pitch to these two counts
      >
        <div className="sw-deck">
          <div ref={winRef} className="sw-win" tabIndex={0} role="listbox" aria-label="Looks, one at a time. Up and down to step.">
            {looks.map((l, i) => (
              <div
                key={l.id}
                ref={(el) => { pills.current[i] = el; }}
                id={`${uid}-p${i}`}
                className="sw-pill"
                data-i={i}
                role="option"
                aria-selected={i === curIdx}
                style={tokens(l)}
                onClick={() => pick(i, true)} // tapping a neighbour brings it to the centre
              >
                <span><b>{l.name}</b><small>{l.mood}</small></span>
                <i />{l.s !== l.a && <i />}
              </div>
            ))}
          </div>
          <div className="sw-rail">
            <button type="button" className="sw-fold" aria-label="Collapse the look picker" onClick={() => close(true)}>
              <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" /></svg>
            </button>
            <span className="sw-ct" aria-hidden="true">{curIdx + 1}/{n}</span>
          </div>
        </div>
        <div ref={capRef} className="sw-cap">
          <StatusDot />
          <div className="sw-rw">
            <div ref={rowRef} className="sw-strip" role="radiogroup" aria-label="All looks. Left and right to move, Enter to pick.">
              {looks.map((l, i) => (
                <button
                  key={l.id}
                  ref={(el) => { bars.current[i] = el; }}
                  type="button"
                  className={i === nd && gap ? "sw-bar sw-gp" : "sw-bar"} // a gap where designs end and palettes begin
                  data-i={i}
                  role="radio"
                  aria-checked={i === curIdx}
                  aria-label={`${l.name}, ${kind(l)}`}
                  tabIndex={i === curIdx ? 0 : -1}
                  style={{ "--sw-b": l.g, "--sw-a": l.a } as CSSProperties}
                >
                  <i />
                </button>
              ))}
            </div>
            <span className="sw-lb" aria-hidden="true">{nd > 0 ? "Designs" : "Palettes"}</span>
            {gap && <span className="sw-lb sw-lb2" aria-hidden="true">Palettes</span>}
            <span ref={chipRef} className="sw-chip" aria-hidden="true"><i /><b ref={chipNameRef} /><span ref={chipKindRef} /></span>
          </div>
          <button
            type="button"
            className="sw-tg"
            role="switch"
            aria-checked={lite}
            aria-label="Performance mode"
            title={lite ? "Performance mode on: effects rest" : "Performance mode: effects rest, the design stays"}
            onClick={() => { setLite(!lite); toast(lite ? "Full effects back on" : "Performance mode on. Effects rest, the design stays."); }}
          >
            <i><svg viewBox="0 0 16 8" aria-hidden="true"><path className="sw-wv" d="M1 4q1.75-5 3.5 0t3.5 0 3.5 0 3.5 0" /><path className="sw-fl" d="M1 4h14" /></svg></i>
          </button>
        </div>
      </div>
      <p className="sw-sr" aria-live="polite">{open ? `${L.name}, ${kind(L)}, ${curIdx + 1} of ${n}` : ""}</p>
    </div>
  );
}

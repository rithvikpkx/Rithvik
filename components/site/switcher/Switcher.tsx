"use client";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { useDesign } from "../DesignProvider";
import { useSite } from "../SiteProvider";
import StatusDot from "../StatusDot";
import { chipLeft, clamp, fitPitch, gapOf, indexAt, pitchOf, stripeX } from "./strip";
import "./switcher.css";

const UI = 'var(--font-geist-sans, system-ui), system-ui, -apple-system, "Segoe UI", sans-serif'; // palettes have no display face
const NUDGE_KEY = "rithvik-sw-seen";
const LEAVE_MS = 450; // a mouse that leaves the open bar has this long to come back before it folds

/** One look as the picker draws it: ground, ink, accent, second colour and display face. */
type Look = { id: string; name: string; design: boolean; g: string; f: string; a: string; s: string; font: string };
/** The strip's geometry in client px, read once per hover, press, open or resize: left edge, top, bottom, width,
 *  stripe pitch, and the capsule's ends relative to the strip (the peek chip stays between them). */
type Geo = { x: number; y0: number; y1: number; w: number; p: number; l: number; r: number };
type St = {
  open: boolean; hot: number; leaveT: number;
  scrub: boolean; sid: number | null; relI: number; relT: number; // strip skimming
  rc: Geo | null; refocus: boolean; outId: number | null; outX: number; outY: number;
  looks: Look[]; nd: number; current: string; setDesign: (id: string, from?: [number, number], opts?: { instant?: boolean; silent?: boolean }) => void;
};

const kind = (L: Look) => (L.design ? "design" : "palette");
const focusOn = (el: HTMLElement | null | undefined) => el?.focus({ preventScroll: true });
const inside = (r: DOMRect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/** Writes a look's tokens onto an element (the peek chip); the CSS derives the rest. */
function wear(el: HTMLElement, L: Look) {
  const s = el.style;
  s.setProperty("--sw-g", L.g); s.setProperty("--sw-f", L.f); s.setProperty("--sw-a", L.a); s.setProperty("--sw-s", L.s); s.setProperty("--sw-df", L.font);
}
/** The same tokens as a style object, for elements React draws. */
const tokens = (L: Look) => ({ "--sw-g": L.g, "--sw-f": L.f, "--sw-a": L.a, "--sw-s": L.s, "--sw-df": L.font }) as CSSProperties;

/** The look picker, bottom-left, in one fixed dark finish (no blur, no springs, no rAF). Idle it is one pill wearing
 *  the current look: its palette and its name. Hovering it (or tapping it) puts the capsule in its place: status lamp |
 *  one two-tone stripe per look, designs then palettes | performance switch. Skim the stripes to name a look, release
 *  to pick it. Picks switch instantly and quietly: the view-transition sweep and the toast would fire on every pick. */
export default function Switcher() {
  const { entries, current, setDesign } = useDesign();
  const { lite, setLite, toast } = useSite();
  const uid = useId();

  const looks = useMemo<Look[]>(() => entries.map((e) => e.kind === "design"
    ? { id: e.id, name: e.meta.name, design: true, g: e.meta.swatch[0], f: e.meta.swatch[1], a: e.meta.swatch[2], s: e.meta.swatch[3], font: e.meta.cardFont }
    : { id: e.id, name: e.name.replace(/\s*\(.*\)$/, ""), design: false, g: e.swatch[0], f: e.swatch[1], a: e.swatch[2], s: e.swatch[2], font: UI }), [entries]);
  const n = looks.length, nd = looks.filter((l) => l.design).length;
  const curIdx = Math.max(0, looks.findIndex((l) => l.id === current));

  const [open, setOpen] = useState(false);
  // The nudge: once per tab, a few seconds in, a chip beside the idle pill; never again after the picker was opened.
  const [nudge, setNudge] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const curRef = useRef<HTMLButtonElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const chipNameRef = useRef<HTMLElement>(null);
  const chipKindRef = useRef<HTMLSpanElement>(null);
  const bars = useRef<(HTMLButtonElement | null)[]>([]);
  // Mutable state for the once-bound listeners (never read during render).
  const s = useRef<St>({
    open: false, hot: -1, leaveT: 0, scrub: false, sid: null, relI: -1, relT: 0,
    rc: null, refocus: false, outId: null, outX: 0, outY: 0, looks, nd, current, setDesign,
  });
  useEffect(() => { Object.assign(s.current, { looks, nd, current, setDesign }); });

  /** The page wears look i now: instantly and without a toast, so skimming never starts a sweep. */
  function pick(to: number) {
    const st = s.current, L = st.looks[clamp(to, 0, st.looks.length - 1)];
    if (L && L.id !== st.current) st.setDesign(L.id, undefined, { instant: true, silent: true });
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

  /** Puts the capsule in the pill's place. `focus` moves keyboard focus onto the look in use (a keyboard or tap open). */
  function openPicker(focus: boolean) {
    const st = s.current;
    clearTimeout(st.leaveT); st.leaveT = 0;
    if (st.open) return;
    Object.assign(st, { open: true, rc: null, refocus: focus });
    setOpen(true);
    setNudge(false);
    try { localStorage.setItem(NUDGE_KEY, "1"); } catch { /* not remembered */ }
  }

  /** Folds back to the pill. `refocus` hands focus back to it (Esc); a tap outside or a mouse leaving keeps its own target. */
  function close(refocus: boolean) {
    const st = s.current;
    clearTimeout(st.leaveT); st.leaveT = 0;
    if (!st.open) return;
    Object.assign(st, { open: false, scrub: false, sid: null, refocus });
    heat(-1);
    setOpen(false);
  }

  // After the capsule shows (or hides): a keyboard or tap open takes focus to the look in use; a keyboard close gives it back to the pill.
  useLayoutEffect(() => {
    const st = s.current;
    if (!st.refocus) return;
    st.refocus = false;
    if (open) focusBar(Math.max(0, st.looks.findIndex((l) => l.id === st.current)));
    else focusOn(curRef.current);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- focusBar only touches refs

  // The look list changed (a palette added or removed): forget the old stripes' marks.
  useEffect(() => {
    const st = s.current;
    bars.current.length = looks.length;
    st.hot = -1; st.rc = null;
    chipRef.current?.removeAttribute("data-on");
  }, [looks]);

  // The nudge, once per tab, never after an open.
  useEffect(() => {
    let seen = false;
    try { seen = localStorage.getItem(NUDGE_KEY) === "1" || sessionStorage.getItem(NUDGE_KEY) === "1"; } catch { /* storage blocked: still nudge */ }
    if (seen) return;
    const on = setTimeout(() => { if (!s.current.open) setNudge(true); try { sessionStorage.setItem(NUDGE_KEY, "1"); } catch { /* once per load then */ } }, 6000);
    const off = setTimeout(() => setNudge(false), 16000);
    return () => { clearTimeout(on); clearTimeout(off); };
  }, []);

  // The once-bound listeners: the strip's skim, the mouse moving away, outside taps, resizes.
  useEffect(() => {
    const st = s.current, html = document.documentElement, row = rowRef.current, cap = capRef.current;
    if (!row || !cap) return; // fewer than two looks: nothing is drawn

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
      if (up && i >= 0) { st.relI = i; st.relT = Date.now(); pick(i); }
    };
    const onLeave = () => { if (!st.scrub) heat(-1); };
    // a tapped stripe must not leave its chip up: only keyboard focus names it
    const keyFocus = (el: HTMLElement) => { try { return el.matches(":focus-visible"); } catch { return true; } }; // older engines: assume keyboard
    const onFocusIn = (e: FocusEvent) => { const i = barIdx(e.target); if (i >= 0 && !st.scrub && keyFocus(e.target as HTMLElement)) heat(i); };
    /* A click that lands on a stripe came without a captured press (assistive tech, or capture refused): pick it.
       A captured press clicks the strip itself, and its pick was made on release. */
    const onRowClick = (e: MouseEvent) => {
      const i = barIdx(e.target);
      if (i >= 0 && !st.scrub && !(i === st.relI && Date.now() - st.relT < 600)) pick(i);
    };

    /* A mouse that leaves the capsule folds it back to the pill after a short grace, so a pointer that strays and
       returns keeps it open. Read by position on the document, not by enter/leave: the capsule appears under a
       pointer that never "entered" it. Never mid-skim, and never while the keyboard is working inside it. */
    const onDocMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !st.open || st.scrub) return;
      const r = cap.getBoundingClientRect(), pad = 16;
      if (e.clientX >= r.left - pad && e.clientX <= r.right + pad && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad) {
        clearTimeout(st.leaveT); st.leaveT = 0;
        return;
      }
      if (st.leaveT) return;
      st.leaveT = window.setTimeout(() => {
        st.leaveT = 0;
        if (!st.scrub && !rootRef.current?.querySelector(":focus-visible")) close(false);
      }, LEAVE_MS);
    };

    /* A tap or click that both starts and ends outside the picker folds it. Pointer events, not click: iOS sends no
       click for a tap on plain text. During a view transition every event lands on <html>, so those are placed by geometry. */
    const mine = (e: PointerEvent) => e.target === html
      ? inside(cap.getBoundingClientRect(), e.clientX, e.clientY)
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
      [row, "pointerenter", onEnter, undefined], [row, "pointerdown", onDown as EventListener, undefined], [row, "pointermove", onMove as EventListener, undefined],
      [row, "pointerup", release as EventListener, undefined], [row, "pointercancel", release as EventListener, undefined],
      [row, "lostpointercapture", release as EventListener, undefined], // capture taken away mid-skim: picks nothing
      [row, "pointerleave", onLeave, undefined], [row, "focusin", onFocusIn as EventListener, undefined], [row, "focusout", onLeave, undefined],
      [row, "click", onRowClick as EventListener, undefined],
      [document, "pointermove", onDocMove as EventListener, { passive: true }],
      [document, "pointerdown", onDocDown as EventListener, true], [document, "pointerup", onDocUp as EventListener, true], [document, "pointercancel", onDocCancel, true],
      [window, "resize", onResize, undefined],
    ];
    on.forEach(([t, type, fn, o]) => t.addEventListener(type, fn, o));
    return () => {
      on.forEach(([t, type, fn, o]) => t.removeEventListener(type, fn, o));
      clearTimeout(st.leaveT);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- handlers only touch refs and setters

  /** Keys inside the open capsule: Left/Right/Home/End walk the stripes, Enter/Space pick, Esc folds back to the pill.
   *  (T is the site's own key.) */
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const st = s.current, k = e.key, b = barIdx(e.target);
    if (e.metaKey || e.ctrlKey || e.altKey || !st.open) return;
    if (k === "Escape") { e.preventDefault(); close(true); return; }
    if (b < 0) return;
    if (k === "ArrowRight" || k === "ArrowDown") focusBar(b + 1);
    else if (k === "ArrowLeft" || k === "ArrowUp") focusBar(b - 1);
    else if (k === "Home") focusBar(0);
    else if (k === "End") focusBar(st.looks.length - 1);
    else if (k === "Enter" || k === " ") pick(b);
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
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) close(false); }} // tabbing away folds it
    >
      <div className="sw-closed" hidden={open} data-nudge={nudge || undefined}>
        <button
          ref={curRef}
          type="button"
          className={`sw-cur sw-puck sw-origin${L.s === L.a ? " sw-one" : ""}`} // sw-puck: the agent's cursor; sw-origin: the sweep starts here
          style={tokens(L)}
          aria-expanded={open}
          aria-controls={`${uid}-bar`}
          aria-label={`Look: ${L.name}. Open the look picker`}
          onPointerEnter={(e) => { if (e.pointerType === "mouse") openPicker(false); }} // hover opens for a mouse; a tap opens on click
          onClick={(e) => openPicker(e.detail === 0)} // Enter/Space (detail 0) takes focus to the stripes
        >
          <i /><i /><b>{L.name}</b>
        </button>
        {nudge && (
          <span className="sw-hint" role="status">
            <b>{n} looks</b><span className="sw-hint-k"> · hover here or press <kbd>T</kbd></span><span className="sw-hint-t"> · tap to pick one</span>
          </span>
        )}
      </div>
      <div
        id={`${uid}-bar`}
        className="sw-panel"
        role="group"
        aria-label="Look picker"
        hidden={!open}
        style={{ "--sw-n": String(n), "--sw-nd": String(nd) } as CSSProperties} // the CSS fits the stripe pitch to these two counts
      >
        <div ref={capRef} className="sw-cap sw-origin">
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

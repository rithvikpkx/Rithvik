"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Icon } from "../Glyph";
import { raise, raiseOnFrameFocus } from "./stack";
import "./windows.css";

// Header elements that must keep their own click instead of starting a window drag.
const INTERACTIVE = "a, button, input, select, textarea, label, [role=button]";

type Props = {
  title: React.ReactNode;
  icon: string;
  label: string; // aria-label
  name: string; // data-win: how the agent addresses it ("email", "resume", ...)
  className?: string; // e.g. "resume-win" | "composer-win"
  place?: "center" | "corner"; // first-open position (mockup: resume centred, composer bottom-right)
  actions?: React.ReactNode; // extra header buttons, left of the close button
  onClose: () => void;
  initialFocus?: string; // CSS selector inside the window to focus on open
  opened?: unknown; // the layer object that opened it (useSite().layers.<kind>): a new one means "opened again", so come forward
  children: React.ReactNode;
};

/** The shared draggable, resizable, non-modal floating window: several can be open; a press brings one forward; drag
 *  by the header, resize from the corner; Esc closes the one holding focus. Focus moves in on open and returns on
 *  close. ≤640px it becomes a bottom sheet via CSS (no drag, no resize). */
export default function Window({ title, icon, label, name, className = "", place = "center", actions, onClose, initialFocus, opened, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose); // useSite().close changes identity per render; keep the effect stable
  useEffect(() => { closeRef.current = onClose; });

  // Place using the real rendered size (the opening scale animation doesn't affect offset sizes).
  useLayoutEffect(() => {
    const w = ref.current;
    if (!w || innerWidth <= 640) return;
    const ww = w.offsetWidth, wh = w.offsetHeight;
    const x = place === "center" ? (innerWidth - ww) / 2 : innerWidth - ww - 32;
    const y = place === "center" ? (innerHeight - wh) / 2 : innerHeight - wh - 104;
    w.style.left = Math.max(8, Math.min(innerWidth - ww - 8, x)) + "px";
    // keep clear of the header (76px) only when there is room: on a short viewport that margin pushed the footer off-screen
    w.style.top = Math.max(innerHeight - wh - 8 >= 76 ? 76 : 8, Math.min(innerHeight - wh - 8, y)) + "px";
    raise(w);
  }, [place]);

  useEffect(() => (ref.current ? raiseOnFrameFocus(ref.current) : undefined), []);

  // Focus in on open, restore on close.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const w = ref.current;
    ((initialFocus && w?.querySelector<HTMLElement>(initialFocus)) || w)?.focus({ preventScroll: true });
    return () => { prev?.focus?.({ preventScroll: true }); };
  }, [initialFocus]);

  // Opened again while already open (another project, the Email button again): it may sit behind another window, so
  // bring it forward and take focus, or the click looks like it did nothing.
  const firstOpened = useRef(opened);
  useEffect(() => {
    const w = ref.current;
    if (!w || opened === firstOpened.current) return;
    raise(w);
    w.focus({ preventScroll: true });
  }, [opened]);

  /** Esc closes the window holding focus (key events from inside only, so with several open only the one in use goes).
   *  preventDefault marks it consumed so the agent dock leaves it alone; a control inside that handles Esc itself
   *  (the composer's confirm step, a search box) calls preventDefault or stops propagation first. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    closeRef.current();
  };

  // Drag straight on the DOM (no React state per move); header controls stay clickable.
  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    const w = ref.current;
    // Pointer capture retargets the click to the header, so a link pressed here (the resume's Open PDF / Download)
    // never got its click: skip the drag for every interactive control, not just buttons.
    if (!w || innerWidth <= 640 || (e.target as Element).closest(INTERACTIVE)) return;
    const dx = e.clientX - w.offsetLeft, dy = e.clientY - w.offsetTop;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      w.style.left = Math.max(80 - w.offsetWidth, Math.min(innerWidth - 80, ev.clientX - dx)) + "px";
      w.style.top = Math.max(8, Math.min(innerHeight - 48, ev.clientY - dy)) + "px";
    };
    const bar = e.currentTarget;
    const up = () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); bar.removeEventListener("pointercancel", up); };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up); bar.addEventListener("pointercancel", up);
  };

  return (
    <section ref={ref} className={`win front ${className}`} data-win={name} aria-label={label} tabIndex={-1} style={{ outline: "none" }}
      onPointerDownCapture={(e) => raise(e.currentTarget)} onKeyDown={onKeyDown}>
      <header className="win-bar" onPointerDown={startDrag}>
        <span className="win-title"><Icon name={icon} />{title}</span>
        <span className="win-actions">
          {actions}
          <button type="button" className="ui-ic" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </span>
      </header>
      {children}
    </section>
  );
}

/** The floating windows' shared stacking and placement, so the agent (and a click) can bring any of them forward
 *  and move or resize them. Windows carry `data-win="<name>"`; the detached chat is one of them. */

const BASE = 94; // above `.win.front` (93); a handful of windows stays far below the toasts (120) and login panel (200)
const z = (el: HTMLElement) => Number(el.style.zIndex) || 0;
/** Marks the window in front (`data-back` on the rest): their title bars dim, so it is clear which one is in use. */
function mark(front: HTMLElement | undefined) {
  document.querySelectorAll<HTMLElement>("[data-win]").forEach((w) => w.toggleAttribute("data-back", w !== front));
}
/** After a window closes: the next one down is the one in front. */
export function refront() {
  mark([...document.querySelectorAll<HTMLElement>("[data-win]")].filter((w) => w.style.zIndex).sort((a, b) => z(b) - z(a))[0]);
}
/** A press inside an embedded page (the resume) never reaches this document: the frame taking focus is the only sign, so
 *  its window comes forward on that. Called by each window while it is mounted; returns the cleanup. */
export function raiseOnFrameFocus(el: HTMLElement): () => void {
  const onBlur = () => { const f = document.activeElement; if (f instanceof HTMLIFrameElement && el.contains(f)) raise(el); };
  window.addEventListener("blur", onBlur);
  return () => { window.removeEventListener("blur", onBlur); queueMicrotask(refront); };
}
/** Brings a window above the others. The raised windows are renumbered from BASE in their current order each time,
 *  so z-index stays bounded however often windows are pressed (a bare counter crept over the toasts and login panel). */
export function raise(el: HTMLElement) {
  // only windows raised before take part: the docked chat (data-win too) keeps its CSS stacking until it is raised
  const others = [...document.querySelectorAll<HTMLElement>("[data-win]")].filter((w) => w !== el && w.style.zIndex);
  mark(el);
  if (z(el) && others.every((w) => z(w) < z(el))) return; // already in front: nothing to renumber
  others.sort((a, b) => z(a) - z(b));
  [...others, el].forEach((w, i) => { w.style.zIndex = String(BASE + i); });
}

export const SPOTS = ["right", "left", "center", "top-right", "top-left", "bottom-right", "bottom-left"] as const;
export type Spot = (typeof SPOTS)[number];
export type Size = "small" | "medium" | "large" | "full";
const SIZES: Record<Size, [number, number]> = { small: [0.3, 0.45], medium: [0.45, 0.65], large: [0.62, 0.82], full: [0.96, 0.9] };

const sizeOf = (size: Size) => ({ w: Math.max(300, Math.round(innerWidth * SIZES[size][0])), h: Math.max(240, Math.round(innerHeight * SIZES[size][1])) });
/** Where a window of `w` x `h` goes for a named spot, kept on screen. */
function cornerOf(s: Spot, w: number, h: number) {
  const m = 16;
  const x = s.includes("left") ? m : s.includes("right") ? innerWidth - w - m : (innerWidth - w) / 2;
  const y = s.startsWith("top") ? 76 : s.startsWith("bottom") ? innerHeight - h - m : (innerHeight - h) / 2;
  return { left: Math.round(Math.max(8, Math.min(innerWidth - w - 8, x))), top: Math.round(Math.max(8, Math.min(innerHeight - h - 8, y))) };
}
/** The box place() would give a window, without moving one. */
export function spotRect(spot: Spot, size: Size) {
  const { w, h } = sizeOf(size), { left, top } = cornerOf(spot, w, h);
  return { left, top, right: left + w, bottom: top + h };
}

/** Moves and/or resizes a window to a named spot and size (fractions of the viewport), kept on screen. */
export function place(el: HTMLElement, spot?: Spot, size?: Size) {
  if (innerWidth <= 640) return; // phones get bottom sheets
  if (size) {
    const { w, h } = sizeOf(size);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  }
  const { left, top } = cornerOf(spot ?? "center", el.offsetWidth, el.offsetHeight);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  raise(el);
}

/** The open window called `name`, if any. */
export const windowEl = (name: string) => document.querySelector<HTMLElement>(`[data-win="${CSS.escape(name)}"]`);

import { clearRegion, clearSpot, coverLevel, coverage, lookPoint as lookAt, revealDelta, type Point, type Rect } from "@/lib/agent/visible";

/** The DOM side of lib/agent/visible: measures what floats over the page right now and scrolls targets into the part
 *  of the viewport the visitor can actually see. The cursor, tours, section and footnote scrolls and the page context
 *  all go through here, so none of them puts something behind the chat panel. */

/** Everything that floats over the page: the agent dock (its bar, or the open panel, sheet or floating chat), the
 *  floating windows (data-win), the tour HUD, the sticky header and the look picker. */
const OCCLUDERS = ".agent, [data-win], .tour-hud, .ly-head, .theme-dial-aside";

/** Reduced motion or performance mode: nothing glides, and scrolls jump. */
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** The next frame; a hidden tab has none, so a timer stands in rather than stalling the cursor's queue. */
const frame = () => new Promise<void>((r) => { requestAnimationFrame(() => r()); setTimeout(r, 100); });
const toRect = (r: DOMRect): Rect => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
const zOf = (el: Element) => parseInt(getComputedStyle(el).zIndex) || 0;

/** The part of the layout viewport on screen (the visual viewport shrinks when a phone's keyboard is up). */
export function viewRect(): Rect {
  const v = window.visualViewport;
  return v ? { left: v.offsetLeft, top: v.offsetTop, right: v.offsetLeft + v.width, bottom: v.offsetTop + v.height }
    : { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: innerHeight };
}

/** The rects of what covers `target` (or the page, without one): every floating layer except the one holding the
 *  target and, for a target inside a layer, those stacked below it (the docked chat doesn't hide a window's field). */
export function occluderRects(target?: Element): Rect[] {
  const own = target?.closest(OCCLUDERS) ?? null, floor = own ? zOf(own) : -Infinity;
  const out: Rect[] = [];
  document.querySelectorAll(OCCLUDERS).forEach((el) => {
    if (el === own || (target && (el.contains(target) || target.contains(el))) || el.parentElement?.closest(OCCLUDERS)) return;
    if (own && zOf(el) <= floor) return;
    const r = el.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(el).visibility !== "hidden") out.push(toRect(r));
  });
  return out;
}

/** Where the visitor is looking: the middle of the clear part of the viewport. */
export const lookPoint = (): Point => lookAt(viewRect(), occluderRects());

/** A point on `el` the visitor can see, or null when it is off screen or behind a floating layer. */
export function spotOf(el: Element): Point | null {
  const p = clearSpot(toRect(el.getBoundingClientRect()), viewRect(), occluderRects(el));
  if (!p) return null;
  // the stacking order has the last word: a layer the geometry let through may still be painted over this spot
  const hit = document.elementFromPoint(p.x, p.y), cover = hit?.closest(OCCLUDERS);
  return hit && cover && !cover.contains(el) && !el.contains(hit) ? null : p;
}

/** Waits for a smooth scroll to come to rest (a few still frames), at most `max` ms. */
async function settle(max = 1000) {
  const t0 = performance.now();
  let last = scrollY, still = 0;
  while (performance.now() - t0 < max) {
    await frame();
    still = scrollY === last ? still + 1 : 0;
    last = scrollY;
    if (still >= 4 && performance.now() - t0 > 120) return; // a smooth scroll can take a frame or two to start
  }
}

/** The rect to place for `align`. Scrolling a section to its start honours the design's scroll-margin (which leaves
 *  its padding out and its heading just under the header); the header itself is already an occluder, so its height
 *  comes back out. Returns the rect and whether it already carries its own gap. */
function placeRect(el: Element, align: "start" | "center"): { r: Rect; gap: boolean } {
  const r = toRect(el.getBoundingClientRect());
  const m = align === "start" ? parseFloat(getComputedStyle(el).scrollMarginTop) || 0 : 0;
  if (!m) return { r, gap: false };
  const head = document.querySelector(".ly-head")?.getBoundingClientRect().bottom ?? 0;
  return { r: { ...r, top: r.top - m + Math.max(0, head) }, gap: true };
}

/** Scrolls the page so `el` sits in the clear part of the viewport ("start": its top at the top of the clear band;
 *  "center": centred, or left alone when already visible) and resolves once it is there, with whether any of it can
 *  be seen. Instant when calm. Something inside a floating layer doesn't move with the page, so it isn't scrolled; a
 *  target nothing clear lines up with (a phone covered by a sheet) falls back to a plain scrollIntoView. */
export async function reveal(el: Element, align: "start" | "center" = "center"): Promise<boolean> {
  await frame(); // a panel that closed or moved aside this tick has rendered by now
  if (!el.isConnected) return false;
  if (!el.closest(OCCLUDERS)) {
    const behavior = calm() ? "auto" : "smooth";
    const { r, gap } = placeRect(el, align);
    const dy = revealDelta(r, viewRect(), occluderRects(el), align, gap ? 0 : undefined);
    if (dy === null) el.scrollIntoView({ block: align, behavior });
    else if (Math.abs(dy) > 2) window.scrollBy({ top: dy, behavior });
    if (dy === null || Math.abs(dy) > 2) await (behavior === "auto" ? frame() : settle());
  }
  return spotOf(el) !== null;
}

/** How much of the page the open chat covers, for the page feed: "most", "part", or undefined (closed or small). */
export function chatCover(): "most" | "part" | undefined {
  const chat = document.querySelector('.agent[data-open="true"]');
  return chat ? coverLevel(coverage(toRect(chat.getBoundingClientRect()), viewRect())) : undefined;
}

/** True when the open chat leaves less than half the viewport's height (or 40% of its area) clear to read in: the
 *  docked panel on a laptop. A tour then floats it to the side so the stops show beside it, not behind it. */
export function panelInTheWay(): boolean {
  const chat = document.querySelector('.agent[data-open="true"]'), head = document.querySelector(".ly-head");
  if (!chat) return false;
  const v = viewRect(), occ = [chat, head].filter((e): e is Element => !!e).map((e) => toRect(e.getBoundingClientRect()));
  const r = clearRegion(v, occ);
  const h = (x: Rect) => x.bottom - x.top, a = (x: Rect) => (x.right - x.left) * h(x);
  return !r || h(r) < h(v) / 2 || a(r) < a(v) * 0.4;
}

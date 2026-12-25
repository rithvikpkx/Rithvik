/** What the visitor can actually see: the viewport minus whatever floats over the page (the chat panel or sheet, the
 *  floating windows, the tour HUD, the sticky header). Pure geometry in viewport pixels; the DOM adapter
 *  (components/site/agent/visible.ts) measures the rects and scrolls. Used wherever RAG places or points at something:
 *  the cursor, tours, section and footnote scrolls, and the page context's "section in view". */

export type Rect = { left: number; top: number; right: number; bottom: number };
export type Point = { x: number; y: number };

/** A clear region narrower than this (px, or half the viewport if that is less) is a strip beside a panel, not a
 *  place to read: the region search prefers anything at least this wide. */
const READ_W = 480;
/** ...and at least this tall (px, or a quarter of the viewport if that is less). */
const READ_H = 160;
/** A target's visible part smaller than this (px) on either side doesn't count as visible. */
const MIN_SPOT = 8;
/** Gap kept between a centred or top-aligned target and the edge of the clear region (px). */
const PAD = 16;

const width = (r: Rect) => r.right - r.left;
const height = (r: Rect) => r.bottom - r.top;
const area = (r: Rect) => Math.max(0, width(r)) * Math.max(0, height(r));
const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The overlap of two rects, or null when they don't overlap. Pure. */
export function intersect(a: Rect, b: Rect): Rect | null {
  const r = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return r.left < r.right && r.top < r.bottom ? r : null;
}

/** The largest rect inside `bounds` that no occluder overlaps, or null when they cover it all. With `read`, regions
 *  wide and tall enough to read in win over larger thin strips (a strip beside a centred panel). Every maximal empty
 *  rect has each edge on the bounds or on an occluder's edge, so trying those edges finds it; the handful of
 *  occluders on a page keeps that cheap. Pure. */
export function largestClear(bounds: Rect, occluders: Rect[], read = false): Rect | null {
  const occ = occluders.map((o) => intersect(o, bounds)).filter((o): o is Rect => !!o);
  const ls = [bounds.left, ...occ.map((o) => o.right)], rs = [bounds.right, ...occ.map((o) => o.left)];
  const ts = [bounds.top, ...occ.map((o) => o.bottom)], bs = [bounds.bottom, ...occ.map((o) => o.top)];
  const minW = Math.min(READ_W, width(bounds) / 2), minH = Math.min(READ_H, height(bounds) / 4);
  let best: Rect | null = null, bestScore = 0;
  for (const left of ls) for (const right of rs) {
    if (right <= left) continue;
    for (const top of ts) for (const bottom of bs) {
      if (bottom <= top) continue;
      const r = { left, top, right, bottom };
      if (occ.some((o) => overlaps(o, r))) continue;
      // readable regions score above any strip: their area plus the bounds' whole area
      const score = area(r) + (read && width(r) >= minW && height(r) >= minH ? area(bounds) : 0);
      if (score > bestScore) { best = r; bestScore = score; }
    }
  }
  return best;
}

/** The region of the viewport the visitor can read: the largest clear rect, preferring one wide and tall enough to
 *  read over a thin strip beside a panel. Null when the occluders cover everything. Pure. */
export const clearRegion = (view: Rect, occluders: Rect[]) => largestClear(view, occluders, true);

/** The middle of the clear region (else of the viewport): where the visitor is looking. Pure. */
export function lookPoint(view: Rect, occluders: Rect[]): Point {
  const r = clearRegion(view, occluders) ?? view;
  return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
}

/** Where the cursor can point at `target`: inside its largest visible part (capped near its top-left, like a hand
 *  reaching for a heading), or null when it is off screen or hidden behind the occluders. Pure. */
export function clearSpot(target: Rect, view: Rect, occluders: Rect[]): Point | null {
  const onScreen = intersect(target, view);
  const r = onScreen && largestClear(onScreen, occluders);
  if (!r || width(r) < MIN_SPOT || height(r) < MIN_SPOT) return null;
  return { x: r.left + Math.min(width(r) / 2, 140), y: r.top + Math.min(height(r) / 2, 60) };
}

/** The vertical band a target should land in. The clear region when the target shares enough of its columns (a
 *  section spanning the page shows its left side beside a right-hand window); otherwise the tallest stretch of the
 *  target's own columns that nothing covers (a card at the far right under a left-hand window). Pure. */
function bandFor(target: Rect, view: Rect, occluders: Rect[]): Rect | null {
  const region = clearRegion(view, occluders);
  const shared = region ? Math.min(target.right, region.right) - Math.max(target.left, region.left) : 0;
  if (region && shared >= Math.min(width(target), 160)) return region;
  const cols = { left: Math.max(target.left, view.left), right: Math.min(target.right, view.right) };
  if (cols.right <= cols.left) return null;
  const column = largestClear({ ...cols, top: view.top, bottom: view.bottom }, occluders.filter((o) => o.left < cols.right && cols.left < o.right));
  return column && width(column) >= MIN_SPOT ? column : null;
}

/** How far to scroll the page (px, positive = down) so `target` sits in the clear part of the view: "start" puts its
 *  top at the top of the clear band; "center" leaves an already visible target alone, else centres it in the band (or
 *  tops it when it is taller than the band). Null when nothing clear lines up with it: scrolling can't reveal it.
 *  Pure. */
export function revealDelta(target: Rect, view: Rect, occluders: Rect[], align: "start" | "center" = "center", pad = PAD): number | null {
  const band = bandFor(target, view, occluders);
  if (!band) return null;
  const h = height(target), room = height(band) - 2 * pad;
  if (align === "center" && target.top >= band.top && target.bottom <= band.bottom) return 0;
  if (align === "center" && h <= room) return target.top - (band.top + (height(band) - h) / 2);
  return target.top - (band.top + pad);
}

/** How much of the view a rect covers, 0-1. Pure. */
export function coverage(r: Rect, view: Rect): number {
  const v = area(view), on = intersect(r, view);
  return v && on ? area(on) / v : 0;
}

/** The chat panel's coverage in words for the page feed: "most" of the page (a phone sheet, full screen), "part" of
 *  it (the docked panel), or undefined when it is closed or out of the way. Pure. */
export function coverLevel(fraction: number): "most" | "part" | undefined {
  return fraction >= 0.45 ? "most" : fraction >= 0.12 ? "part" : undefined;
}

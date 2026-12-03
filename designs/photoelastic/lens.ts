// The Lenticular section transition's geometry, kept pure so it can be tested. A section entering the view is shown
// through a sheet of lenses: each lens shows a slat of the section whose width follows a sweep that runs across the
// page as the boundary rises, scaled by how hard the page is moving (`e`), so at rest every slat is full width and
// the section is simply there. lenticular.ts turns this into one clip-path polygon per moving section.

/** How far behind the left edge the right edge's slats start to widen (the sweep's skew across the page). */
export const SWEEP = 0.55;

const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** Lens pitch in px: about 70 lenses across, never finer than 9 px so a slat still reads as a ridge. */
export const pitch = (w: number) => Math.max(9, Math.min(18, w / 70));

/** How far a section has come in, 0..1: 0 as its top crosses the bottom of the view, 1 once it is `span` of the view
 *  height up. Outside that band the section is either not yet seen or fully arrived. */
export const progress = (top: number, vh: number, span = 0.75) => clamp01((vh - top) / Math.max(1, vh * span));

/** The share of lens `xn` (its centre, 0..1 across the page) the entering section fills at progress `p`, with the
 *  effect's strength `e` (0 = at rest, every slat full). Smoothstepped so a slat eases open rather than snapping. */
export function coverage(p: number, xn: number, e: number): number {
  let q = clamp01(p * (1 + SWEEP) - SWEEP * xn);
  q = q * q * (3 - 2 * q);
  return 1 - clamp01(e) * (1 - q);
}

/** The clip-path polygon points for a section `w` x `h` px seen through lenses of pitch `P`: one rect per lens,
 *  traced along a bottom edge `pad` px below the box (and up to `pad` px above it, so ornaments that overhang stay in
 *  the slats). `null` means every slat is full, so no clip at all. */
export function comb(w: number, h: number, P: number, p: number, e: number, pad = 240): string | null {
  const n = Math.ceil(w / P), top = -pad, bot = h + pad;
  const f = (v: number) => `${v.toFixed(2)}px`;
  let pts = "", full = true;
  for (let i = 0; i < n; i++) {
    const q = coverage(p, ((i + 0.5) * P) / w, e);
    if (q < 0.999) full = false;
    const sw = q * P;
    if (sw < 0.25) continue; // a sub-pixel slat would only flicker
    const x0 = i * P, x1 = Math.min(x0 + sw + 0.35, (i + 1) * P, w); // 0.35px of overlap hides hairline seams
    pts += `${f(x0)} ${f(bot)},${f(x0)} ${f(top)},${f(x1)} ${f(top)},${f(x1)} ${f(bot)},`;
  }
  if (full) return null;
  return pts ? pts.slice(0, -1) : "0px 0px,0px 0px,0px 0px"; // nothing open yet: a zero-area polygon shows nothing
}

/** Eases `cur` toward `target` over `dt` seconds, faster on the way up than down (the lenses catch at once when the
 *  page moves, then settle flat over a few tenths of a second when it stops). */
export function approach(cur: number, target: number, dt: number, up = 9, down = 5): number {
  const k = 1 - Math.exp(-dt * (target > cur ? up : down));
  const v = cur + (target - cur) * k;
  return Math.abs(target - v) < 0.002 ? target : v;
}

/** How far the card leans mid-flip: a sine bump over progress, scaled by the strength (0 at either end, at rest). */
export const bend = (p: number, e: number) => Math.sin(Math.PI * clamp01(p)) * clamp01(e);

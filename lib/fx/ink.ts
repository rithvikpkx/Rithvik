/** Pure geometry for the Ink Ripple case-sheet transition (components/site/fx/ink): a ragged circular wavefront that
 *  sweeps out from the click point, the band of wet ink riding it, and the rings that trail behind. Everything is in
 *  the case body's own px; the DOM driver turns these into clip-path paths and SVG strokes. */

/** Seamless ragged-edge noise on the unit circle, in about [-1, 1]. Integer harmonics keep r(0) === r(2pi), so the
 *  front never shows a seam; `t` boils it slowly and `seed` gives each ripple its own outline. */
export function ragged(theta: number, t: number, seed = 0): number {
  const s = seed * 1.618;
  return (
    0.5 * Math.sin(3 * theta + 1.3 + s + t * 0.9) +
    0.3 * Math.sin(5 * theta + 4.1 + s * 2.3 - t * 1.4) +
    0.2 * Math.sin(9 * theta + 2.7 + s * 3.7 + t * 2.1) +
    0.12 * Math.sin(14 * theta + 0.6 + s * 5.1 - t * 2.9)
  ) / 1.12;
}

/** Points of a ragged ring of mean radius `r` around (cx, cy): `amp` px of wobble, `n` vertices, clockwise on screen. */
export function ringPoints(cx: number, cy: number, r: number, amp: number, t: number, seed = 0, n = 72): [number, number][] {
  const out: [number, number][] = [];
  const rr = Math.max(0, r);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = Math.max(0, rr + ragged(a, t, seed) * amp * Math.min(1, rr / Math.max(1, amp * 2))); // a tiny ring stays round instead of turning inside out
    out.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k]);
  }
  return out;
}

/** One closed subpath from points, rounded to 0.1px (short strings keep per-frame style writes cheap). */
export function subpath(pts: [number, number][]): string {
  if (!pts.length) return "";
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += `L${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  return d + "Z";
}

/** A ragged disc as an SVG path (for clip-path: path()). */
export function discPath(cx: number, cy: number, r: number, amp: number, t: number, seed = 0): string {
  return subpath(ringPoints(cx, cy, r, amp, t, seed));
}

/** A ragged annulus between rIn and rOut, both edges sharing one outline so the band keeps an even width; drawn with
 *  the evenodd rule, so the inner subpath is the hole. */
export function annulusPath(cx: number, cy: number, rIn: number, rOut: number, amp: number, t: number, seed = 0): string {
  return subpath(ringPoints(cx, cy, rOut, amp, t, seed)) + subpath(ringPoints(cx, cy, Math.max(0, rIn), amp, t, seed));
}

/** Distance from (x, y) to the farthest corner of a w*h box: the radius the front must reach to cover it. */
export function farthest(x: number, y: number, w: number, h: number): number {
  return Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
}

/** Quadratic ease in-out: the front gathers, races, then slows as it leaves the box. */
export const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

/** The state of a ripple at progress p (0-1): the front's radius, the envelope k that fades the ink and fringe in
 *  at the start and out at the end, and the wavelength `wv` (px) the band and rings are measured in. */
export function rippleAt(p: number, reach: number, wv: number): { r: number; k: number; wv: number } {
  const q = Math.min(1, Math.max(0, p));
  const k = Math.min(1, q / 0.08) * (1 - Math.max(0, (q - 0.72) / 0.28));
  return { r: easeInOut(q) * (reach + wv * 2), k, wv };
}

/** The trailing rings behind the front: radius and opacity for each, damped so the third is a whisper. */
export function trailing(r: number, wv: number, k: number, count = 3): { r: number; a: number }[] {
  const out: { r: number; a: number }[] = [];
  for (let i = 1; i <= count; i++) {
    const ri = r - i * wv * 1.15;
    if (ri <= 2) break;
    out.push({ r: ri, a: k * 0.32 * Math.exp(-(i - 1) * 0.75) });
  }
  return out;
}

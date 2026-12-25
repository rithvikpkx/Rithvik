// The tent flap's zipper, kept pure so it can be tested. The flap is the shell; the slider runs down its middle and
// the two sides part above it along a curve: a narrow V where the slider holds the tapes, flaring out as the canvas
// falls open, until each side hangs as a strip at the tent's edge. Everything is in CSS px of the flap's box.

export const N = 40; // samples up each edge of the opening
const Q = 1.35; // how sharply the edges peel away above the slider

/** Clamps v to [a, b]. */
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** A px value as path or polygon text: a tenth of a pixel is plenty. */
const f1 = (v: number) => v.toFixed(1);
/** Positive modulo. */
const mod = (v: number, m: number) => ((v % m) + m) % m;

/** The flap's measurements: its box, the seam, the slider's travel (y0 shut, y1 open), the tooth pitch `tp`, the
 *  widest half-opening `G` (the rest stays as a strip of canvas at each side) and the fall-open length `lam`. */
export type Zip = { W: number; H: number; cx: number; y0: number; y1: number; tp: number; G: number; lam: number };

/** Sizes a zipper for a flap of W x H. */
export function zipLayout(W: number, H: number): Zip {
  const tp = 7 * clamp(W / 640, 0.75, 1.45);
  return { W, H, cx: W / 2, y0: Math.max(30, H * 0.09), y1: H - Math.max(44, tp * 6.5), tp, G: Math.max(8, W / 2 - clamp(W * 0.07, 22, 64)), lam: H * 0.35 };
}

/** The opening for a pull of p (0 shut .. 1 open): the slider's y, then for each sample going up from the slider the
 *  half-width of the gap, its y, and the edge's slope (d gap / d height; it falls to 0 where the canvas hangs straight). */
export type Edges = { ys: number; gap: number[]; ey: number[]; sl: number[] };

/** Samples both (mirrored) edges of the opening; samples crowd toward the slider, where the edge bends most. */
export function zipEdges(z: Zip, p: number): Edges {
  p = clamp(p, 0, 1);
  const ys = z.y0 + p * (z.y1 - z.y0), S = z.W * (0.05 + 0.5 * p + 1.3 * Math.pow(p, 5)), dTop = ys + z.tp * 3, c = 0.1 + 0.2 * p;
  const gap: number[] = [], ey: number[] = [], sl: number[] = [];
  for (let i = 0; i <= N; i++) {
    const d = dTop * Math.pow(i / N, 1.6), u = d / z.lam, e = Math.exp(-Math.pow(u, Q)), raw = S * (1 - e) + c * d;
    const t = Math.tanh(raw / z.G); // the canvas eases into its hanging strip instead of creasing where it reaches it
    gap.push(z.G * t);
    ey.push(ys - d);
    sl.push(((S / z.lam) * e * Q * Math.pow(u, Q - 1) + c) * (1 - t * t));
  }
  return { ys, gap, ey, sl };
}

/** The flap's clip-path: everything outside the opening (down the left edge to the slider, back up the right). */
export function flapClip(z: Zip, e: Edges): string {
  let s = "polygon(-12px -24px";
  for (let i = N; i >= 1; i--) s += `,${f1(z.cx - e.gap[i])}px ${f1(e.ey[i])}px`;
  s += `,${f1(z.cx)}px ${f1(e.ys)}px`;
  for (let i = 1; i <= N; i++) s += `,${f1(z.cx + e.gap[i])}px ${f1(e.ey[i])}px`;
  return `${s},${f1(z.W + 12)}px -24px,${f1(z.W + 12)}px ${f1(z.H + 12)}px,-12px ${f1(z.H + 12)}px)`;
}

/** One side's edge (side -1 left, 1 right) as a polyline from the top of the opening down to the slider, pushed
 *  `off` px off the edge along its outward normal (positive: onto the canvas, negative: into the opening). Returns the
 *  path and its length, which is what keeps every tooth in its place on the tape. */
export function edgePath(z: Zip, e: Edges, side: -1 | 1, off: number): { d: string; len: number } {
  let d = "", len = 0, px = 0, py = 0;
  for (let i = N; i >= 0; i--) {
    const k = Math.hypot(1, e.sl[i]), x = z.cx + side * e.gap[i] + (side * off) / k, y = e.ey[i] + (off * e.sl[i]) / k;
    d += `${i === N ? "M" : "L"}${f1(x)} ${f1(y)}`;
    if (i < N) len += Math.hypot(x - px, y - py);
    px = x; py = y;
  }
  return { d, len };
}

/** The same side carried on from the slider straight down the shut seam to below the hem (appended to an edgePath). */
export function seamTail(z: Zip, e: Edges, side: -1 | 1, off: number): string {
  return `L${f1(z.cx + side * off)} ${f1(e.ys + z.tp)}L${f1(z.cx + side * off)} ${f1(z.H + 12)}`;
}

/** The stroke-dashoffset that puts a tooth (a dash `th` long, one every `tp`) on every tape position of its side.
 *  Along the stroked path the tape coordinate runs tau0 + s (s = arc length): for an open edge tau0 = ys - len, for
 *  the shut seam starting at the slider tau0 = ys. The right side's teeth sit half a pitch lower, so they mesh. */
export function toothOffset(tau0: number, th: number, tp: number, side: -1 | 1): number {
  return mod(tau0 - (side > 0 ? tp / 2 : 0) + th / 2, tp);
}

/** Where a released pull runs to: past half way or on a downward flick it opens by itself, the other way it shuts,
 *  a slow let-go coasts a little, and a still one stays where it was put (null). v is in pulls per second. */
export function settle(p: number, p0: number, v: number): number | null {
  const went = p - p0;
  if ((went > 0 && p > 0.55) || (v > 1.1 && p > 0.3)) return 1;
  if ((went < 0 && p < 0.5) || p < 0.05 || (v < -1.1 && p < 0.7)) return 0;
  if (Math.abs(v) > 0.5) return clamp(p + v * 0.22, 0, 1);
  return null;
}

/** One step of the pull tab's swing: an under-damped spring toward `target` (radians). Returns [angle, velocity]. */
export function swing(ang: number, vel: number, target: number, dt: number): [number, number] {
  const v = vel + ((target - ang) * 95 - vel * 8.5) * dt;
  return [ang + v * dt, v];
}

// The slider and its pull tab, drawn for a 7px tooth pitch about the slider's point; scaled by tp / 7 where used.
export const SLIDER = "M-7 -14.6L7 -14.6Q11.2 -14.6 10.4 -10.4L7.7 7.8Q7.7 12 3.5 12L-3.5 12Q-7.7 12 -7.7 7.8L-10.4 -10.4Q-11.2 -14.6 -7 -14.6Z";
export const PULL = "M-3.9 1.4L3.9 1.4L6.1 11.2L6.1 31.7Q6.1 37.8 0 37.8Q-6.1 37.8 -6.1 31.7L-6.1 11.2Z";

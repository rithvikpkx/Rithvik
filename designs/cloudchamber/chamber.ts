// Cloud Chamber's arithmetic: hero pixels as the shader's view units, the 1 cm scale bar derived from the alpha range,
// when the magnet may knock out another electron, and the log-spiral path a contact-cloud pair is drawn with. Pure, so
// node:test can check it (chamber.test.ts). View units match the shader: y runs -1 (bottom) to 1 (top) over the host's
// height, x runs -aspect..aspect, the centre is 0.

export type Vec2 = [number, number];

/** A point in the host (CSS px from its top-left, y down) in view units. */
export function toView(x: number, y: number, w: number, h: number): Vec2 {
  return [(x / Math.max(1, w) * 2 - 1) * (w / Math.max(1, h)), 1 - (y / Math.max(1, h)) * 2];
}

/** A view-unit point back to host CSS px (y down); the inverse of toView. */
export function fromView(v: Vec2, w: number, h: number): Vec2 {
  const H = Math.max(1, h);
  return [(v[0] / (w / H) + 1) / 2 * w, (1 - v[1]) / 2 * H];
}

/** Real ²¹⁰Po alphas (5.30 MeV) run about 3.9 cm in air, so the chamber's 1 cm is the drawn range divided by 3.9. */
export const RANGE_CM = 3.9;

/** CSS px of one centimetre on a host `h` px tall whose alphas run `range` view units. */
export function cmPx(h: number, range: number): number {
  return Math.max(0, range * (h / 2) / RANGE_CM);
}

/** True when `v` lies inside `k` times the source's radius (`src` = centre x, y, radius in view units). */
export function inSource(v: Vec2, src: readonly number[], k: number): boolean {
  return src[2] > 0 && Math.hypot(v[0] - src[0], v[1] - src[1]) < src[2] * k;
}

export type Emit = { t: number; x: number; y: number } | null;

/** Whether the magnet may knock out another electron: never twice within `gap` seconds, and only after the pole has
 *  moved `dist` view units since the last one, so a resting pointer spawns nothing. */
export function shouldEmit(last: Emit, t: number, x: number, y: number, gap = 0.7, dist = 0.06): boolean {
  if (!last) return true;
  return t - last.t >= gap && Math.hypot(x - last.x, y - last.y) >= dist;
}

/** Points of an electron track in an SVG frame (y down): a straight lead-in of length `lead` along -y from the origin,
 *  then a logarithmic spiral (tightness `b`, radius `r0` down to `r1`) turning clockwise, the closed form the shader
 *  uses (curvature grows as the electron slows). `n` samples by arc length. */
export function spiralPoints(lead: number, r0: number, r1: number, b: number, n: number): Vec2[] {
  const q = Math.sqrt(1 + b * b), L = lead + (r0 - r1) * q / b;
  // the spiral's start tangent must be straight up (0, -1); solve for the radial direction u (see the shader)
  const t: Vec2 = [0, -1], h = 1;
  const u: Vec2 = [(-b * t[0] + h * t[1]) / q, (-h * t[0] - b * t[1]) / q];
  const p1: Vec2 = [0, -lead], c: Vec2 = [p1[0] - u[0] * r0, p1[1] - u[1] * r0], phi0 = Math.atan2(u[1], u[0]);
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const d = (i / Math.max(1, n - 1)) * L;
    if (d < lead) { out.push([0, -d]); continue; }
    const r = r0 - (d - lead) * b / q, a = phi0 + h * Math.log(r0 / r) / b;
    out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return out;
}

/** The same track as an SVG path string, rounded to 0.1. */
export function spiralPath(lead: number, r0: number, r1: number, b: number, n = 48): string {
  return spiralPoints(lead, r0, r1, b, n).map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
}

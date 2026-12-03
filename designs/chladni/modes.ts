// Chladni's plate arithmetic: the square-plate eigenmodes the look rings in, their pitch, the pitch dial's hysteresis,
// and a mode's figure as a stipple of dots for the section ornaments. The same field is evaluated per grain on the GPU
// (meta.ts); this is its CPU twin. Pure, so node:test can check it (modes.test.ts).

/** One eigenmode (n, m, sign): the plate's displacement is f(u, v) = cos(nπu)cos(mπv) + sign·cos(mπu)cos(nπv). */
export type Mode = readonly [n: number, m: number, sign: 1 | -1];

/** A run of modes ordered roughly by pitch: the dial's stops, and one per section going down the page. */
export const MODES: readonly Mode[] = [
  [1, 2, 1], [1, 3, -1], [2, 3, 1], [1, 4, 1], [2, 4, -1], [3, 4, 1], [1, 5, -1],
  [2, 5, 1], [3, 5, 1], [4, 5, -1], [2, 7, -1], [3, 7, 1], [5, 6, 1], [4, 7, -1],
];

/** The mode the hero plate rings in before anyone touches it (and its calm still). */
export const START = 8;

/** A mode's pitch in Hz: a free square plate's frequencies rise with n² + m² (29.4 Hz sets this plate's size). */
export const hz = ([n, m]: Mode) => Math.round(29.4 * (n * n + m * m));

/** The readout engraved under a plate: "(3,5) · 1,000 Hz". */
export const readout = (k: Mode) => `(${k[0]},${k[1]}) · ${String(hz(k)).replace(/\B(?=(\d{3})+$)/g, ",")} Hz`;

/** The plate's displacement at (u, v), both 0–1. Sand rests where this is zero. */
export function field([n, m, s]: Mode, u: number, v: number): number {
  const a = Math.PI * u, b = Math.PI * v;
  return Math.cos(n * a) * Math.cos(m * b) + s * Math.cos(m * a) * Math.cos(n * b);
}

/** The pitch dial: which stop a pointer at `frac` (0–1 across the bench) selects, given the current stop `i` of
 *  `count`. A stop is only left once the pointer is a quarter-stop past its edge, so a still hand never flickers
 *  between two figures. */
export function tune(i: number, frac: number, count: number): number {
  const f = Math.max(0, Math.min(0.9999, frac)) * count;
  return f < i - 0.25 || f > i + 1.25 ? Math.floor(f) : i;
}

/** A small repeatable scatter in [-0.5, 0.5) for dot `i`, so a figure's grains never sit on a grid. */
const jitter = (i: number, salt: number) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };

/** A mode's figure as sand: marching squares over a `res` x `res` grid finds where the nodal lines cross each cell,
 *  and every crossing becomes one grain. Returned as an SVG path of zero-length strokes ("M x y h0", drawn with round
 *  caps) in a `size` x `size` box, y down. */
export function nodalDots(k: Mode, res = 18, size = 100): string {
  const step = 1 / res, out: string[] = [];
  let id = 0;
  // where f crosses zero between two corner values a and b, as a share of the edge
  const cut = (a: number, b: number) => a / (a - b);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const u0 = i * step, v0 = j * step, u1 = u0 + step, v1 = v0 + step;
      const f00 = field(k, u0, v0), f10 = field(k, u1, v0), f01 = field(k, u0, v1), f11 = field(k, u1, v1);
      const pts: [number, number][] = [];
      if (f00 * f10 < 0) pts.push([u0 + cut(f00, f10) * step, v0]);
      if (f01 * f11 < 0) pts.push([u0 + cut(f01, f11) * step, v1]);
      if (f00 * f01 < 0) pts.push([u0, v0 + cut(f00, f01) * step]);
      if (f10 * f11 < 0) pts.push([u1, v0 + cut(f10, f11) * step]);
      if (pts.length < 2) continue;
      // one grain per cell, midway along the line's chord through it, nudged a little off the line
      const x = (pts[0][0] + pts[1][0]) / 2 + jitter(id, 1) * step * 0.3, y = (pts[0][1] + pts[1][1]) / 2 + jitter(id, 2) * step * 0.3;
      id++;
      out.push(`M${(x * size).toFixed(1)} ${(y * size).toFixed(1)}h0`);
    }
  }
  return out.join("");
}

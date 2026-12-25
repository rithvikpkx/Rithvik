/** Pure model of the Galton Board toy (components/site/play/Galton.tsx): balls drop through ROWS rows of pegs, each
 *  bounce going right with probability p, and land in ROWS + 1 bins, so the heap is exactly binomial. Leaning the board
 *  moves p; the predicted normal curve and the readout follow. Geometry is in device px, measured in ball diameters. */

export const ROWS = 10;
export const BALLS = 180;
export const CAP_ROWS = 18; // balls stack three abreast, at most this many rows per bin
const COLS = [1, 0, 2]; // fill order across a bin's three columns: middle, left, right

/** Chance that a bounce goes right for a lean in [-1, 1] (0 = level). */
export const prob = (lean: number) => 0.5 + 0.28 * Math.max(-1, Math.min(1, lean));

/** Mean and standard deviation of the bin a ball lands in. */
export const moments = (p: number, n = ROWS) => ({ mu: n * p, sigma: Math.sqrt(n * p * (1 - p)) });

/** Exact binomial probability of landing in bin k. */
export function binom(k: number, p: number, n = ROWS): number {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
  return c * Math.pow(p, k) * Math.pow(1 - p, n - k);
}

/** The normal approximation's expected ball count at (continuous) bin u for `total` balls. */
export function curve(u: number, p: number, total: number, n = ROWS): number {
  const { mu, sigma } = moments(p, n);
  return (total * Math.exp(-0.5 * ((u - mu) / sigma) ** 2)) / (sigma * Math.sqrt(2 * Math.PI));
}

/** One ball's whole path: ROWS coin flips with chance p of going right; returns the bin it lands in. */
export function drop(p: number, rand: () => number, n = ROWS): number {
  let j = 0;
  for (let r = 0; r < n; r++) if (rand() < p) j++;
  return j;
}

/** The board laid out in a w*h px box: ball diameter d, peg spacing (dx, dy), peg radius, the board's own box, the
 *  hopper's neck, the first peg row, the bins' top and their floor. */
export type Board = { d: number; dx: number; dy: number; pegR: number; bx: number; by: number; bw: number; bh: number; cx: number; neckY: number; yP: number; yBin: number; floorY: number };

/** Fits the board into a w*h px box, centred at (cxFrac * w, h / 2). */
export function layout(w: number, h: number, cxFrac = 0.5): Board {
  const units = 1.5 + 5 + 1.4 + (ROWS - 1) * 2.6 + 2.2 + CAP_ROWS + 2.3; // case top, hopper, neck, peg rows, gap, bins, base
  const d = Math.max(2, Math.min((h * 0.92) / units, (w * 0.94) / 35.4));
  const bw = Math.round(35.4 * d), bh = Math.round(units * d);
  const bx = Math.round(w * cxFrac - bw / 2), by = Math.round((h - bh) / 2), cx = bx + bw / 2;
  const neckY = by + 6.5 * d, yP = by + 7.9 * d, dy = 2.6 * d, yBin = yP + (ROWS - 1) * dy + 2.2 * d;
  return { d, dx: 3 * d, dy, pegR: d * 0.4, bx, by, bw, bh, cx, neckY, yP, yBin, floorY: yBin + CAP_ROWS * d };
}

/** Where a ball rests on peg (row r, index j), or at the mouth of bin j when r === ROWS. */
export function seat(b: Board, r: number, j: number): [number, number] {
  return r < ROWS ? [b.cx + (j - r / 2) * b.dx, b.yP + r * b.dy - (b.d / 2 + b.pegR)] : [b.cx + (j - ROWS / 2) * b.dx, b.yBin];
}

/** Where the c-th ball to land in a bin comes to rest (three abreast, bottom row first). */
export function slot(b: Board, bin: number, c: number): [number, number] {
  const col = COLS[c % 3], row = Math.floor(c / 3);
  return [b.cx + (bin - ROWS / 2) * b.dx + (col - 1) * b.d * 0.99, b.floorY - (row + 0.5) * b.d * 0.99];
}

/** A ball's position t (0-1) through one hop from (x0, y0) to (x1, y1): it falls faster and faster, with a small
 *  bounce off the peg it leaves. */
export function hop(t: number, x0: number, y0: number, x1: number, y1: number, d: number): [number, number] {
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t * t - d * 0.42 * Math.sin(Math.PI * t) * (1 - t * 0.5)];
}

/** A small seeded PRNG, so the reduced-motion still and the tests are repeatable. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paths for the Play field's miniature board: for each of `count` balls, its peg index after each of `rows` rows
 *  (the last entry is its bin). Seeded, so the miniature renders the same on the server and the client. */
export function miniRuns(count: number, rows: number, seed: number): number[][] {
  const r = prng(seed);
  return Array.from({ length: count }, () => {
    const path: number[] = [];
    let j = 0;
    for (let k = 0; k < rows; k++) { if (r() < 0.5) j++; path.push(j); }
    return path;
  });
}

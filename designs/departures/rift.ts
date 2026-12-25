// Departures' section transition, Rift, kept pure so it can be tested. The hero is cut into square cells; each cell
// gets a distance from a jagged tear line (plus a pull toward the middle and a little noise), and one progress value
// (0..1, from the scroll) sweeps a front out from the tear: cells the front reaches first collapse into smaller
// squares, then drop out as holes; a collapsing cell that touches a hole burns orange. motion.ts turns the three
// sets into clip-path paths: what is left of the hero, the orange edge, and its glow.

/** How wide the collapsing band is, in distance units (a cell spends this much of the front's travel shrinking). */
export const BAND = 0.36;

/** The cut-up hero: grid size, cell size and size in CSS px, each cell's distance from the tear, and the largest. */
export type Rift = { cols: number; rows: number; cell: number; w: number; h: number; dist: Float32Array; max: number };

/** The three clip paths for one progress value (`keep` empty when nothing is left). */
export type RiftPaths = { keep: string; edge: string; glow: string; holes: number };

/** Deterministic 0..1 noise for two integers, so the same hero always tears the same way. */
export function hash2(i: number, j: number): number {
  let x = (i * 374761393 + j * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Cuts a w×h box into cells of `cell` px and measures every cell against a jagged tear running across at `tearY`
 *  (px from the top); `span` (px) is the vertical scale of a tear, about a viewport. */
export function riftGrid(w: number, h: number, cell: number, tearY: number, span: number): Rift {
  const c = Math.max(4, cell), cols = Math.max(1, Math.ceil(w / c)), rows = Math.max(1, Math.ceil(h / c));
  const s = Math.max(1, span), dist = new Float32Array(cols * rows);
  let walk = 0, max = 0;
  for (let i = 0; i < cols; i++) {
    walk += (hash2(i, 7) - 0.5) * 0.06; walk *= 0.9; // a slow random walk keeps the line ragged but continuous
    const yc = tearY + s * (0.07 * Math.sin(i * 0.23 + 1.3) + 0.035 * Math.sin(i * 0.71) + walk);
    const xf = Math.abs((i + 0.5) / cols - 0.46); // the middle opens first, the sides follow
    for (let j = 0; j < rows; j++) {
      const d = Math.abs((j + 0.5) * c - yc) / (s * 0.55) + xf * 0.38 + hash2(i, j) * 0.2;
      const k = j * cols + i;
      dist[k] = d;
      if (dist[k] > max) max = dist[k]; // the stored (float32) value, so max really bounds the array
    }
  }
  return { cols, rows, cell: c, w, h, dist, max };
}

/** Progress of the tear for a scroll position: 0 until the hero's foot (`bottom`, in document px) reaches the
 *  viewport's foot, 1 once the hero has risen to `head + overlap` from the top (the next section is then clear of it). */
export function riftProgress(scrollY: number, bottom: number, vh: number, head: number, overlap: number): number {
  const start = Math.max(0, bottom - vh), span = Math.max(120, Math.min(bottom, vh) - head - overlap);
  return Math.min(1, Math.max(0, (scrollY - start) / span));
}

/** Rounds to a tenth of a px (shorter path strings, no visible difference). */
const r1 = (v: number) => Math.round(v * 10) / 10;
/** One square (or rectangle) as a closed sub-path. */
const rect = (x: number, y: number, w: number, h: number) => `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}z`;

/** The clip paths at progress p: intact cells merged into runs per row, collapsing cells as shrinking squares (full
 *  size where they border a hole, since those burn), the burning cells (inset a touch) and their glow (grown). */
export function riftPaths(g: Rift, p: number): RiftPaths {
  const { cols, rows, cell: c, dist } = g, n = cols * rows;
  const f = Math.min(1, Math.max(0, p)) * (g.max + BAND * 1.05); // the front: past max + band, every cell is a hole
  const state = new Uint8Array(n); // 0 intact, 1 collapsing, 2 hole
  let holes = 0;
  for (let k = 0; k < n; k++) {
    const d = dist[k];
    if (d < f - BAND) { state[k] = 2; holes++; } else if (d < f) state[k] = 1;
  }
  const keep: string[] = [], edge: string[] = [], glow: string[] = [];
  const o = Math.max(1, c * 0.08), gl = c * 0.35;
  for (let j = 0; j < rows; j++) {
    let run = -1; // first column of the current run of full cells
    const flush = (end: number) => { if (run >= 0) keep.push(rect(run * c, j * c, (end - run) * c, c)); run = -1; };
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i, st = state[k];
      if (st === 2) { flush(i); continue; }
      if (st === 0) { if (run < 0) run = i; continue; }
      const burns = (i > 0 && state[k - 1] === 2) || (i < cols - 1 && state[k + 1] === 2) || (j > 0 && state[k - cols] === 2) || (j < rows - 1 && state[k + cols] === 2);
      if (burns) {
        if (run < 0) run = i; // a burning cell is whole: the orange is drawn over it
        edge.push(rect(i * c + o, j * c + o, c - 2 * o, c - 2 * o));
        glow.push(rect(i * c - gl, j * c - gl, c + 2 * gl, c + 2 * gl));
        continue;
      }
      flush(i);
      const q = Math.min(1, (f - dist[k]) / BAND), side = c * (0.9 - 0.32 * q * q), off = (c - side) / 2;
      keep.push(rect(i * c + off, j * c + off, side, side));
    }
    flush(cols);
  }
  return { keep: keep.join(""), edge: edge.join(""), glow: glow.join(""), holes };
}

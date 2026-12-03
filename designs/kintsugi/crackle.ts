/** Procedural line work for Kintsugi's CSS surfaces (pure, tested in kintsugi.test.ts): a tileable craquelure for the
 *  glazed tiles and a gold seam path for the section ornament. Both are deterministic, so the server and the client
 *  render the same markup. */
import { seeded, type Pt } from "./mend.ts";

const f1 = (v: number) => Number(v.toFixed(1));

/** A wobbly crack from a to b: the midpoint of each half nudged sideways, so no line is ruler-straight. */
function crack(a: Pt, b: Pt, rand: () => number): Pt[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  const at = (t: number, w: number): Pt => [a[0] + dx * t + nx * w, a[1] + dy * t + ny * w];
  return [a, at(0.33, (rand() - 0.5) * l * 0.16), at(0.66, (rand() - 0.5) * l * 0.16), b];
}

/** The craquelure as SVG path data on a `size` px tile: a jittered lattice of `n` x `n` cell centres, periodic, each
 *  joined to its right and lower neighbour and across one diagonal, so the cells read as crazing shards. Edges that
 *  leave the tile are drawn again one tile over, so the pattern repeats without a seam. */
export function cracklePath(size = 220, n = 5, seed = 3): string {
  const rand = seeded(seed), cell = size / n;
  const pts: Pt[][] = [];
  for (let j = 0; j < n; j++) { pts.push([]); for (let i = 0; i < n; i++) pts[j].push([(i + 0.2 + rand() * 0.6) * cell, (j + 0.2 + rand() * 0.6) * cell]); }
  // the neighbour at (i + di, j + dj), shifted by a tile when it wraps
  const at = (i: number, j: number): Pt => { const p = pts[((j % n) + n) % n][((i % n) + n) % n]; return [p[0] + Math.floor(i / n) * size, p[1] + Math.floor(j / n) * size]; };
  const out: string[] = [];
  const line = (ps: Pt[], ox = 0, oy = 0) => out.push(`M${ps.map((p) => `${f1(p[0] + ox)} ${f1(p[1] + oy)}`).join("L")}`);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = at(i, j), diag = rand() < 0.5;
    const ends: Pt[] = [at(i + 1, j), at(i, j + 1), diag ? at(i + 1, j + 1) : at(i - 1, j + 1)];
    for (const b of ends) {
      const ps = crack(a, b, rand);
      line(ps);
      // a wrapped edge pokes out of the tile: repeat it one tile back so the neighbouring tile carries it in
      const ox = b[0] > size ? -size : b[0] < 0 ? size : 0, oy = b[1] > size ? -size : 0;
      if (ox || oy) line(ps, ox, oy);
      if (ox && oy) { line(ps, ox, 0); line(ps, 0, oy); }
    }
  }
  return out.join("");
}

/** The craquelure tile as a CSS url() (tea-stained hairlines over transparent), for `background` on a glazed surface. */
export function crackleUrl(size = 220, colour = "rgba(74,52,30,.32)", width = 0.9): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'><path d='${cracklePath(size)}' fill='none' stroke='${colour}' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** A gold seam across a 1000 x 40 box for section `index`: one wandering crack edge to edge with a short branch, each
 *  section's its own (seeded by the index). Returns the main line and the branch as path data. */
export function seamPath(index: number): [string, string] {
  const rand = seeded(101 + index * 17);
  const main: Pt[] = [];
  let y = 12 + rand() * 16;
  for (let x = 0; x <= 1000; x += 70 + rand() * 60) { main.push([x, y]); y = Math.min(34, Math.max(6, y + (rand() - 0.5) * 14)); }
  main.push([1000, y]);
  const at = main[1 + Math.floor(rand() * Math.max(1, main.length - 3))];
  const branch: Pt[] = [at, [at[0] + 40 + rand() * 30, at[1] + (rand() < 0.5 ? -1 : 1) * (8 + rand() * 6)], [at[0] + 90 + rand() * 40, at[1] + (rand() - 0.5) * 22]];
  const d = (ps: Pt[]) => `M${ps.map((p) => `${f1(p[0])} ${f1(p[1])}`).join("L")}`;
  return [d(main), d(branch)];
}

// The sand rake's geometry (the Contact garden, garden.tsx): the rake head towed behind the pointer, the grooves its
// tines cut as SVG path data, the islands the resting garden is combed around, and the one hint stroke. Pure, units
// are CSS px inside the garden, so node:test can check it (rake.test.ts).

export const TINES = 5; // grooves the rake cuts at once
export const RINGS = 3; // rings combed around every island

/** A point on the rake head's path, with the unit normal the tines spread along. `brk` starts a new stroke there. */
export type Vertex = { x: number; y: number; nx: number; ny: number; brk: boolean };

/** The rake head: where it is, its normal, and the direction its handle points (toward the pointer). */
export type Head = { x: number; y: number; nx: number; ny: number; hx: number; hy: number; has: boolean };

/** Something the garden is combed around: a stone (a tilted ellipse) or the text block (a rounded box). */
export type Isle =
  | { kind: "stone"; cx: number; cy: number; rx: number; ry: number; rot: number } // rot in degrees
  | { kind: "box"; x: number; y: number; w: number; h: number; r: number };

/** The spacing between grooves for a garden `w` px wide: finer on a phone, never coarser than 10px. */
export const gapFor = (w: number) => Math.max(5, Math.min(10, w * 0.0125));

/** The handle's length: the head trails the pointer by this much. */
export const towFor = (gap: number) => Math.max(14, gap * 2.4);

/** A rake head set down at (x, y), not yet pulled anywhere. */
export const head = (x: number, y: number): Head => ({ x, y, nx: 0, ny: 0, hx: 0, hy: -1, has: false });

/** Pulls the head toward the pointer at (x, y) on a handle `tow` long (a tractrix, so however jerkily the pointer
 *  moves the head's path stays smooth) and returns the new vertices of its path, at most `stride` px apart. Nothing
 *  moves while there is slack in the handle. The first pull, and a reversal sharp enough to flip the tines over,
 *  start a new stroke. Mutates `h`. */
export function pull(h: Head, x: number, y: number, tow: number, stride = 4): Vertex[] {
  const out: Vertex[] = [];
  for (let guard = 0; guard < 400; guard++) { // 400 strides: a pointer that teleports is caught up over a few moves
    const dx = x - h.x, dy = y - h.y, d = Math.hypot(dx, dy);
    if (d <= tow + 0.01) break;
    const hx = dx / d, hy = dy / d, m = Math.min(stride, d - tow), nx = -hy, ny = hx;
    if (!h.has || nx * h.nx + ny * h.ny < 0) out.push({ x: h.x, y: h.y, nx, ny, brk: true });
    h.x += hx * m; h.y += hy * m; h.nx = nx; h.ny = ny; h.hx = hx; h.hy = hy; h.has = true;
    out.push({ x: h.x, y: h.y, nx, ny, brk: false });
  }
  return out;
}

/** A coordinate for path data: a tenth of a pixel is plenty. */
const f = (v: number) => v.toFixed(1);

/** The head's own path through `vs` as SVG path data (stroked wide, it is the band of sand the rake smooths). */
export function centreD(vs: Vertex[]): string {
  return vs.map((v, i) => `${i === 0 || v.brk ? "M" : "L"}${f(v.x)} ${f(v.y)}`).join("");
}

/** The grooves through `vs` as SVG path data: one polyline per tine, `gap` apart along each vertex's normal. */
export function tinesD(vs: Vertex[], gap: number, tines = TINES): string {
  let d = "";
  for (let t = 0; t < tines; t++) {
    const o = (t - (tines - 1) / 2) * gap;
    for (let i = 0; i < vs.length; i++) {
      const v = vs[i];
      d += `${i === 0 || v.brk ? "M" : "L"}${f(v.x + v.nx * o)} ${f(v.y + v.ny * o)}`;
    }
  }
  return d;
}

/** True when (x, y) is on the island or within `grow` px of it: there the rake is lifted. */
export function inIsle(s: Isle, x: number, y: number, grow = 0): boolean {
  if (s.kind === "box") return x >= s.x - grow && x <= s.x + s.w + grow && y >= s.y - grow && y <= s.y + s.h + grow;
  const a = (-s.rot * Math.PI) / 180, dx = x - s.cx, dy = y - s.cy; // into the ellipse's own axes
  const u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a);
  return (u * u) / ((s.rx + grow) ** 2) + (v * v) / ((s.ry + grow) ** 2) <= 1;
}

/** The one unprompted stroke, as the pointer's place at `u` (0–1): a shallow arc through open sand along the garden's
 *  foot. In a `wide` garden it runs under the text block; in a narrow one, across the strip below the stones. */
export function hintPoint(u: number, w: number, h: number, wide: boolean): { x: number; y: number } {
  const wave = Math.sin(u * Math.PI);
  return wide
    ? { x: w * (0.2 + 0.24 * u), y: h - 60 - 34 * wave + 8 * Math.sin(u * 9) }
    : { x: w * (0.46 + 0.44 * u), y: h - 30 - 8 * wave };
}

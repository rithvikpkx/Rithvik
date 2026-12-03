// The Dolly's maths, kept pure so it can be tested. Between the hero and the first section the page pins one screen
// and the scroll walks a camera down the z axis toward the RK chip: a plane at depth z, seen from a camera at depth
// `cam`, is drawn at scale 1 / (z - cam), fades in out of the dark as it comes within reach and fades out again as it
// passes the lens. dolly.ts applies this to the DOM planes and motion.ts to the shader's grid, which zooms by exactly
// three octaves over the walk, so the board looks the same before it and after it.

export const GRID = 28; // the board grid's pitch in CSS px (meta.ts has the same constant as `G`)
export const OCTAVES = 3; // the grid's zoom over the whole walk, in doublings
export const Z_CHIP = 4.3; // where the chip sits
export const Z_END = 4.0; // where the camera stops: 0.3 from the lid, so it fills the screen
export const ARRIVE = 0.72; // the share of the pinned scroll the walk takes; the rest hands off to the section
export const FACT_Z = [1.5, 2.1, 2.7, 3.3]; // the headlines' depths, nearest first
const FOCUS = 0.22; // how far a plane's scale may be from 1 and still be drawn sharp

/** Clamps to 0..1. */
const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
/** The usual smooth step from 0 at `a` to 1 at `b`. */
export function sstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** How far through the pinned stretch the page is, 0..1: `top` is where the passage starts on the page, `travel` how
 *  long it stays pinned. No travel (the calm layout) is no progress. */
export function progress(scrollY: number, top: number, travel: number): number {
  return travel > 0 ? clamp01((scrollY - top) / travel) : 0;
}

/** The camera's depth at progress `p`: it eases off the mark, runs evenly, and settles at the chip by ARRIVE. */
export function camera(p: number): number {
  const t = clamp01(p / ARRIVE);
  return Z_END * (0.7 * t + 0.3 * t * t * (3 - 2 * t));
}

/** The grid's zoom in doublings for a camera depth: 0 before the walk, OCTAVES at its end. */
export const zoom = (cam: number) => OCTAVES * clamp01(cam / Z_END);

/** A text plane at depth `z` from a camera at `cam`: its scale, its opacity (0 beyond reach and again at the lens) and
 *  how far out of focus it is, in px at stage height `h` (the focal plane is one unit ahead of the camera). */
export function plane(z: number, cam: number, h: number): { s: number; o: number; blur: number } {
  const d = z - cam;
  if (d <= 0.08) return { s: 0, o: 0, blur: 0 };
  const s = 1 / d, o = sstep(0.2, 0.52, d) * (1 - sstep(1.25, 1.95, d));
  // sharp for a good stretch either side of the focal plane, so a headline can be read as it passes; the blur
  // filter is applied before the scale, so the circle of confusion is divided by it
  const blur = Math.round((Math.min(h * 0.02, Math.max(0, Math.abs(s - 1) - FOCUS) * h * 0.0105) / s) * 2) / 2;
  return { s, o, blur };
}

/** The chip at progress `p`: its scale, and how much of the screen its lid has taken over (0..1): the lid floods in
 *  as the camera closes on it and thins out again over the hand-off, so the section rises through it. */
export function chip(p: number): { s: number; lid: number } {
  const s = 1 / (Z_CHIP - camera(p));
  return { s, lid: sstep(1.5, 2.9, s) * (1 - sstep(ARRIVE + 0.02, 0.92, p)) };
}

/** The page scroll with the pinned stretch taken out: the board travels with the page, but stands still under the
 *  camera while the passage is pinned. */
export function boardScroll(scrollY: number, top: number, travel: number): number {
  return scrollY <= top ? scrollY : scrollY >= top + travel ? scrollY - travel : top;
}

/** The point the camera flies at, snapped to a crossing of the board's grid: given the stage centre on the board
 *  (`cx`, `cy`, y measured down the board), the nearest crossing. Zooming about a crossing by a whole number of
 *  octaves lands every line back on a line. */
export function vanish(cx: number, cy: number, g = GRID): [number, number] {
  return [Math.round(cx / g) * g, Math.round(cy / g) * g];
}

/** Where the headlines hang, in stage heights from the centre: alternating sides, one above the chip's line and the
 *  next below it. `kx` squeezes the sideways spread on a narrow stage so every plane stays on screen; what it loses
 *  sideways it gains in height, so on a phone the headlines pass over and under the chip instead of across it. */
export function factAt(i: number, kx: number): [number, number] {
  const side = i % 2 ? 1 : -1, tall = 1 - Math.min(1, kx);
  return [side * (0.4 + 0.03 * (i % 3)) * kx, side * (0.11 + 0.1 * tall) + 0.01 * i];
}

/** The sideways squeeze for a stage `w` by `h`: 1 on a wide screen, down to a narrow column on a phone. */
export const squeeze = (w: number, h: number) => Math.max(0.12, Math.min(1.15, w / (h * 1.6) - 0.22));

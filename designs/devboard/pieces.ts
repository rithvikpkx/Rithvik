// Piecewise, Dev Board's portrait effect, as pure state so it can be tested. The photo is diced into square die, like
// a wafer. Around the pointer the die behave like a loose collage: some slide a square away from it, some flip over
// to a bare gold die, some swap their piece of the picture for a neighbour's; when the pointer leaves they go home
// and the portrait is whole again. portrait-fx.tsx turns each die's target into CSS variables and lets transitions
// do the moving.

/** One die: its cell, the behaviour it was last dealt, and whether the pointer currently reaches it. */
export type Die = { c: number; r: number; kind: 0 | 1 | 2 | 3; dx: number; dy: number; sc: number; sr: number; inside: boolean };

/** What a die should be doing right now: its slide (in die widths), whether it shows its gold back, and whose piece
 *  of the picture its face carries. */
export type Target = { ox: number; oy: number; flip: boolean; sc: number; sr: number };

export const REACH = 2.5; // how far the pointer reaches, in die

/** A small seeded generator (mulberry32): the same deal on every visit. */
export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An n by n wafer, every die at home. */
export function wafer(n: number): Die[] {
  const out: Die[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out.push({ c, r, kind: 0, dx: 1, dy: 0, sc: c, sr: r, inside: false });
  return out;
}

/** How strongly the pointer at (`pc`, `pr`, in die from the wafer's corner) holds a die: 1 under it, 0 past REACH. */
export function weight(d: Die, pc: number, pr: number, reach = REACH): number {
  const n = 1 - Math.hypot(d.c + 0.5 - pc, d.r + 0.5 - pr) / reach;
  return n <= 0 ? 0 : n * n * (3 - 2 * n);
}

/** Deals a die a fresh behaviour as the pointer reaches it: slide away (1), flip to gold (2), borrow a neighbour's
 *  piece (3), or stay put (0). The slide runs along one axis, away from the pointer. */
export function deal(d: Die, pc: number, pr: number, n: number, rand: () => number): void {
  const u = rand(), horiz = rand() < 0.5, away = (v: number) => (v >= 0 ? 1 : -1);
  d.dx = horiz ? away(d.c + 0.5 - pc) : 0;
  d.dy = horiz ? 0 : away(d.r + 0.5 - pr);
  d.kind = u < 0.46 ? 1 : u < 0.68 ? 2 : u < 0.9 ? 3 : 0;
  d.sc = d.c; d.sr = d.r;
  if (d.kind === 3) { // the piece comes from one or two squares behind the die, on the pointer's side
    const k = rand() < 0.5 ? 1 : 2;
    d.sc = Math.max(0, Math.min(n - 1, d.c - d.dx * k));
    d.sr = Math.max(0, Math.min(n - 1, d.r - d.dy * k));
    if (d.sc === d.c && d.sr === d.r) d.kind = 1; // at the wafer's edge there is nothing to borrow: slide instead
  }
}

/** A die's target under a hold of weight `w` (0 = home). */
export function target(d: Die, w: number): Target {
  const home: Target = { ox: 0, oy: 0, flip: false, sc: d.c, sr: d.r };
  if (w <= 0.03) return home;
  if (d.kind === 1) return { ...home, ox: d.dx * w * 0.95, oy: d.dy * w * 0.95 };
  if (d.kind === 2) return { ...home, flip: w > 0.22, ox: d.dx * w * 0.3, oy: d.dy * w * 0.3 };
  if (d.kind === 3 && w > 0.18) return { ...home, sc: d.sc, sr: d.sr };
  return home;
}

/** Moves the pointer over the wafer (or off it, with `on` false): deals every die it newly reaches and returns each
 *  die's target, in wafer order. */
export function aim(ds: Die[], pc: number, pr: number, on: boolean, n: number, rand: () => number): Target[] {
  return ds.map((d) => {
    const w = on ? weight(d, pc, pr) : 0;
    if (w > 0.03 && !d.inside) { d.inside = true; deal(d, pc, pr, n, rand); }
    if (w <= 0.03) d.inside = false;
    return target(d, w);
  });
}

/** Where the picture sits in die (`c`, `r`) of an n by n wafer, as CSS background-position percentages. */
export function piece(c: number, r: number, n: number): [string, string] {
  const at = (i: number) => `${n > 1 ? ((i / (n - 1)) * 100).toFixed(3) : "0"}%`;
  return [at(c), at(r)];
}

/** The opening: every die starts scattered up to a square or so from home, about a third of them gold side up, and
 *  each waits a little longer the farther it is from the centre, so the portrait assembles from the middle outward. */
export function scatter(n: number, rand: () => number): { ox: number; oy: number; flip: boolean; delay: number }[] {
  const out = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const d = Math.hypot(c + 0.5 - n / 2, r + 0.5 - n / 2);
    out.push({ ox: (rand() - 0.5) * 2.4, oy: (rand() - 0.5) * 2.4, flip: rand() < 0.3, delay: Math.round(60 + d * 70) });
  }
  return out;
}

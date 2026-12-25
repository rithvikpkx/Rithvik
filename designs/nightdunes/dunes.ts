// Night Dunes' land, kept pure so it can be tested: the hand-inked dune bands as SVG path data (generated once from
// a seed, the same on the server and the client), the height of a ridge at any x (what the walker stands on), and the
// camera maths that turn the page's scroll into a walk. Everything is in stage units: the stage is 1000 units tall
// and its bottom edge is the bottom of the viewport; motion.ts scales a unit to CSS px.

export const INK = "#0c0b12", CREAM = "#f1e6ca", FIRE = "#f4a63c";
/** Stage height, the reference width the dune spacing is tuned for, the walk's length and the widest viewport served. */
export const STAGE = 1000, REF_W = 1600, CAM_MAX = 4200, VIEW_MAX = 3400;
/** How fast each layer slides against the camera (1 = the ridge the walker is on). */
export const DEPTH = { far: 0.18, mid: 0.45, near: 1, fore: 1.45 } as const;
/** Top of each band's box in stage units (its SVG viewBox runs from here to the stage's bottom). */
export const TOP = { far: 480, mid: 550, near: 690, fore: 820 } as const;
/** The highest crest of each band above the stage's bottom, in units (how far it must sink to be gone). */
export const CREST = { far: 500, mid: 430, near: 262 } as const;
const K = STAGE / 700; // the pen's size: line widths and wobble were tuned on a 700px-tall drawing

/** Small seeded PRNG (mulberry32): the drawing is the same on every render. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamps v to [a, b]. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** GLSL-style smoothstep. */
export function sstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Dune cross-section, 0..1 for u in [-1, 1]; the crest sits at u = as, so a positive `as` gives a steep lee side. */
export function shape(u: number, as: number): number {
  if (u <= -1 || u >= 1) return 0;
  const v = u < as ? (u - as) / (1 + as) : (u - as) / (1 - as);
  return Math.pow(Math.cos((v * Math.PI) / 2), 1.35);
}

/** One dune: centre, half-width, height, crest skew and the y of its feet. */
export type Dune = { c: number; w: number; h: number; as: number; base: number };

/** The y of the ridge a set of dunes forms at x (the highest dune wins); `flat` where no dune reaches. */
export function ridge(dunes: Dune[], x: number, flat = 985): number {
  let y = flat;
  for (const d of dunes) {
    const u = (x - d.c) / d.w;
    if (u > -1 && u < 1) y = Math.min(y, d.base - d.h * shape(u, d.as));
  }
  return y;
}

/** A point list with a small random wobble, which is what makes a line look drawn by hand. */
function wob(pts: number[], amp: number, rand: () => number): number[] {
  return pts.map((p) => p + (rand() - 0.5) * 2 * amp);
}

/** A coordinate as path text. A unit is under a pixel, so whole numbers lose nothing and keep the markup small. */
const n = (v: number) => String(Math.round(v));

/** A smooth open stroke through a flat point list: quadratic curves through the midpoints, like a pen would. */
export function stroke(q: number[]): string {
  const len = q.length;
  if (len < 4) return "";
  if (len < 6) return `M${n(q[0])} ${n(q[1])}L${n(q[2])} ${n(q[3])}`;
  let d = `M${n(q[0])} ${n(q[1])}Q${n(q[2])} ${n(q[3])} ${n((q[2] + q[4]) / 2)} ${n((q[3] + q[5]) / 2)}`;
  for (let i = 4; i < len - 2; i += 2) d += `T${n((q[i] + q[i + 2]) / 2)} ${n((q[i + 1] + q[i + 3]) / 2)}`; // T mirrors the last control point: the next real point
  return `${d}L${n(q[len - 2])} ${n(q[len - 1])}`;
}

type Row = { gap: number; h0: number; h1: number; off: number };
export type BandSpec = { len: number; base: number; rows: Row[]; seed: number; lw: number; hatchGap: number };
/** One dune's drawing: its filled body, its bold pen lines and its fine ones (three paths, drawn in that order). */
export type DuneArt = { fill: string; bold: string; fine: string };
export type Band = { len: number; dunes: Dune[]; art: DuneArt[] };

/** Generates one band of overlapping dunes: every dune is its own shape with a wobbly double outline, a slip face
 *  falling from the crest with hatching on the lee side, broken wind ripples on the windward side and a little
 *  stipple near its foot. `rows` are drawn back to front. */
export function buildBand(o: BandSpec): Band {
  const dunes: Dune[] = [], art: DuneArt[] = [];
  o.rows.forEach((row, ri) => {
    const count = Math.ceil(o.len / (row.gap * REF_W)) + 2;
    for (let i = -1; i < count; i++) {
      const rand = rng(o.seed * 977 + ri * 131 + (i + 3) * 17);
      const c = (i + 0.5 + (rand() - 0.5) * 0.5 + row.off) * row.gap * REF_W;
      const w = row.gap * REF_W * (0.78 + rand() * 0.5), h = (row.h0 + rand() * (row.h1 - row.h0)) * STAGE, as = 0.12 + rand() * 0.3;
      if (c - w > o.len || c + w < 0) continue; // wholly outside the band: nothing to draw or stand on
      dunes.push({ c, w, h, as, base: o.base });
      const outline = (steps: number) => { const q: number[] = []; for (let s = 0; s <= steps; s++) { const u = -1 + (2 * s) / steps; q.push(c + u * w, o.base - h * shape(u, as)); } return q; };
      const out = outline(26);
      const fill = `${stroke(out)}L${n(c + w)} ${STAGE}L${n(c - w)} ${STAGE}Z`;
      let bold = stroke(wob(out, 0.9 * K, rand)), fine = stroke(wob(outline(18), 1.6 * K, rand)); // the second, looser pass of the pen
      // the slip face: a ridge line falling from the crest, and hatching between it and the lee outline
      const xc = c + as * w, yc = o.base - h, lee = w * (1 - as);
      const slipAt = (t: number): [number, number] => [xc + t * lee * 0.4 - Math.sin(t * Math.PI) * lee * 0.09, yc + t * h * 0.97];
      const slip: number[] = [];
      for (let s = 0; s <= 7; s++) slip.push(...slipAt(s / 7));
      bold += stroke(wob(slip, 0.8 * K, rand));
      const step = o.hatchGap * (0.85 + rand() * 0.4);
      for (let t = 0.07; t < 0.93; t += step * (0.7 + rand() * 0.6)) {
        if (rand() < 0.1) continue;
        const [xs, ys] = slipAt(t);
        const cv = Math.pow(clamp((o.base - ys) / h, 0, 1), 1 / 1.35); // invert the cross-section: the lee outline at this height
        const xr = c + (as + ((Math.acos(clamp(cv, 0, 1)) * 2) / Math.PI) * (1 - as)) * w;
        const L = (xr - xs) * (0.5 + rand() * 0.42);
        if (L < 4 * K) continue;
        fine += stroke(wob([xs + 2 * K, ys, xs + L * 0.5, ys + L * 0.07, xs + L, ys + L * 0.11], 0.7 * K, rand));
      }
      // wind ripples on the windward face: broken copies of the outline, lower down
      for (let r = 1; r <= 2; r++) {
        let u = -0.86 + rand() * 0.1;
        while (u < as - 0.2) {
          const u1 = Math.min(as - 0.12, u + 0.12 + rand() * 0.3), seg: number[] = [];
          for (let s = 0; s <= 4; s++) { const uu = u + ((u1 - u) * s) / 4; seg.push(c + uu * w, o.base - h * shape(uu, as) * (1 - r * 0.2) + r * h * 0.035); }
          fine += stroke(wob(seg, 0.8 * K, rand));
          u = u1 + 0.06 + rand() * 0.16;
        }
      }
      // a little stipple near the foot of the windward side (zero-length strokes: round caps draw the dots)
      for (let s = 0; s < 9; s++) {
        const u = -0.9 + rand() * (0.85 + as), top = o.base - h * shape(u, as);
        bold += `M${n(c + u * w)} ${n(top + (0.25 + rand() * 0.6) * (o.base - top) + 2 * K)}h.1`;
      }
      art.push({ fill, bold, fine });
    }
  });
  return { len: o.len, dunes, art };
}

/** Pen widths per band, in units (the CSS turns them into px and never lets them fall under a visible hair). */
export const PEN = { far: 1.1 * K, mid: 1.7 * K, near: 2.1 * K } as const;

/** The three bands of the land: far ink dunes with a thin cream line, the cream strip the walker reads against, and
 *  the near ink ridge the walker is on. Each is as long as its share of the walk plus the widest viewport. */
export function buildLand(): { far: Band; mid: Band; near: Band } {
  const len = (depth: number) => Math.ceil(CAM_MAX * depth + VIEW_MAX);
  return {
    far: buildBand({ len: len(DEPTH.far), base: 760, rows: [{ gap: 0.5, h0: 0.17, h1: 0.25, off: 0 }, { gap: 0.36, h0: 0.1, h1: 0.14, off: 0.4 }], seed: 3, lw: 1.1, hatchGap: 0.1 }),
    mid: buildBand({ len: len(DEPTH.mid), base: 900, rows: [{ gap: 0.62, h0: 0.24, h1: 0.32, off: 0.1 }, { gap: 0.44, h0: 0.15, h1: 0.2, off: 0.55 }], seed: 11, lw: 1.7, hatchGap: 0.065 }),
    near: buildBand({ len: len(DEPTH.near), base: 985, rows: [{ gap: 0.7, h0: 0.165, h1: 0.245, off: 0.2 }, { gap: 0.5, h0: 0.1, h1: 0.14, off: 0.6 }], seed: 23, lw: 2.1, hatchGap: 0.085 }),
  };
}

/** Foreground tufts of dry grass: ink blades with a cream edge (two strokes of the same path) on an ink mound. */
export function buildTufts(): { len: number; blades: string; mounds: { x: number; rx: number }[] } {
  const len = Math.ceil(CAM_MAX * DEPTH.fore + VIEW_MAX), rand = rng(40), w = 200, h = 150;
  let blades = "";
  const mounds: { x: number; rx: number }[] = [];
  for (let x = 190; x < len; x += 1250 + rand() * 520) {
    for (let i = 0; i < 13; i++) {
      const bx = x + w * (0.3 + rand() * 0.4), lean = (rand() - 0.5) * w * 0.9, top = STAGE - h * (0.92 - rand() * 0.5);
      blades += `M${n(bx)} ${STAGE}Q${n(bx + lean * 0.35)} ${n(STAGE - h * 0.45)} ${n(bx + lean)} ${n(top)}`;
    }
    mounds.push({ x: Math.round(x + w * 0.5), rx: Math.round(w * 0.36) });
  }
  return { len, blades, mounds };
}

/** A small crest for a section's ornament: one dune with its slip face and three hatch strokes, in a 240 x 64 box. */
export function crest(seed: number): { ridge: string; slip: string; hatch: string } {
  const rand = rng(900 + seed * 37), as = 0.1 + rand() * 0.35, c = 112 + rand() * 16, w = 104, h = 40 + rand() * 12, base = 60;
  const out: number[] = [];
  for (let s = 0; s <= 16; s++) { const u = -1 + (2 * s) / 16; out.push(c + u * w, base - h * shape(u, as)); }
  const xc = c + as * w, yc = base - h, lee = w * (1 - as);
  const slip = [xc, yc, xc + lee * 0.16, yc + h * 0.45, xc + lee * 0.4, yc + h * 0.97];
  let hatch = "";
  for (let i = 0; i < 3; i++) {
    const t = 0.25 + i * 0.24, xs = xc + t * lee * 0.4, ys = yc + t * h * 0.97, L = lee * (0.16 + 0.1 * i);
    hatch += stroke(wob([xs + 2, ys, xs + L * 0.5, ys + L * 0.07, xs + L, ys + L * 0.12], 0.6, rand));
  }
  return { ridge: stroke(wob(out, 0.7, rand)), slip: stroke(wob(slip, 0.5, rand)), hatch };
}

/** How far the camera has walked (units along the near ridge) at a scroll progress of 0..1. A viewport wider than the
 *  drawing allows for travels less, so the right end of a band never shows. */
export function camFor(progress: number, viewUnits: number, nearLen: number): number {
  return clamp(progress, 0, 1) * clamp(nearLen - viewUnits, 0, CAM_MAX);
}

export type Sinks = { far: number; mid: number; near: number };

/** How far each band rests below its drawn place between the hero and the end: the far and middle bands are gone
 *  behind the ridge, and the ridge shows `crestPx` of its tallest dune (u = CSS px per unit). */
export function restSinks(u: number, crestPx: number): Sinks {
  return { far: CREST.far + 30, mid: CREST.mid + 20, near: clamp(CREST.near - crestPx / Math.max(u, 1e-3), 0, 200) };
}

/** Each band's sink (units) for a scroll position: the full land under the hero (lowered by `base` when the hero's
 *  copy needs the room), easing down to `rest` as the hero leaves, and rising whole again over the last screen for
 *  the camp. */
export function sinksAt(scrollY: number, maxScroll: number, vh: number, base: number, rest: Sinks): Sinks {
  // both moves are done within under half a screen of scroll, so the cream band is never behind the next section's
  // (cream) text as it comes up, nor behind the footer's line as the land comes back
  const a = sstep(0, 0.42 * vh, scrollY);
  const z = maxScroll > 1.6 * vh ? sstep(maxScroll - 0.42 * vh, maxScroll, scrollY) : 0; // a page too short for a walk has no second act
  const at = (b: number, r: number) => { const from = Math.min(b, r); return (from + (r - from) * a) * (1 - z); };
  return { far: at(base, rest.far), mid: at(base, rest.mid), near: at(base, rest.near) };
}

/** How far the land must sit down under the hero so the cream band's crests clear the copy (units; 0 = it fits). */
export function heroSink(copyBottom: number, vh: number, u: number, gap = 20): number {
  return Math.max(0, (CREST.mid * u - (vh - copyBottom - gap)) / Math.max(u, 1e-3));
}

/** Advances the walk cycle by the ground covered: one step every 52 units. Returns [phase, direction]. */
export function walkStep(phase: number, dir: number, movedUnits: number): [number, number] {
  return [phase + Math.abs(movedUnits) / 52, Math.abs(movedUnits) > 0.07 ? (movedUnits > 0 ? 1 : -1) : dir];
}

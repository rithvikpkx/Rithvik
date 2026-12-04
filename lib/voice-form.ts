/** Voiceforms: each voice's own shape, a superformula closed curve seeded by its id, so a voice always looks the same
 *  everywhere it appears (the picker, the voice-mode button, the live stage, the invite card). GPT-Live voices draw it
 *  solid, ElevenLabs voices as nested contour lines. Pure (no DOM), so it tests under plain node. */

/** A voice's shape parameters: superformula symmetry and exponents, one wobble harmonic, a turn, and a hue. */
export type Form = { m: number; n1: number; n2: number; n3: number; k: number; wa: number; rot: number; hue: number; ph: number };
export type Pt = [number, number];

/** FNV-1a 32-bit. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** mulberry32: a small seeded generator, so the same id always yields the same form. */
function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map<string, Form>();
/** The form for a voice id (cached). The ranges give stars, crosses, lobes and soft polygons, never needles or plain
 *  circles (the narrowest point stays above half the widest; tested). */
export function formOf(id: string): Form {
  let f = cache.get(id);
  if (!f) {
    const r = rng(hash(id));
    f = { m: [2, 3, 4, 5, 6, 7, 8][Math.floor(r() * 7)], n1: 0.6 + r() * 2.8, n2: 0.5 + r() * 2.5, n3: 0.5 + r() * 2.5, k: 2 + Math.floor(r() * 5), wa: 0.06 + r() * 0.16, rot: r() * Math.PI * 2, hue: Math.floor(r() * 360), ph: r() * Math.PI * 2 };
    cache.set(id, f);
  }
  return f;
}

/** The voice's two colours (OKLCH, readable on light and dark looks): a light tint and a deeper, shifted one. */
export function colorsOf(f: Form): [string, string] {
  return [`oklch(0.8 0.13 ${f.hue})`, `oklch(0.6 0.18 ${(f.hue + 55) % 360})`];
}

/** Superformula radius at angle th. */
function rad(f: Form, th: number): number {
  const a = Math.abs(Math.cos((f.m * th) / 4)) ** f.n2, b = Math.abs(Math.sin((f.m * th) / 4)) ** f.n3;
  return (a + b) ** (-1 / f.n1);
}

/** `n` points of the outline, normalised so the largest radius is 1, each radius scaled by `mod(th)` (audio, breath),
 *  turned by `spin` radians on top of the form's own turn. */
export function points(f: Form, n: number, mod?: (th: number) => number, spin = 0): Pt[] {
  const th = new Array<number>(n), r0 = new Array<number>(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    th[i] = (i / n) * Math.PI * 2;
    r0[i] = rad(f, th[i]) * (1 + f.wa * Math.sin(f.k * th[i] + f.ph));
    if (r0[i] > max) max = r0[i];
  }
  const out: Pt[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = (r0[i] / max) * (mod ? mod(th[i]) : 1), a = th[i] + f.rot + spin;
    out[i] = [Math.cos(a) * r, Math.sin(a) * r];
  }
  return out;
}

const fx = (v: number) => (Math.round(v * 10) / 10).toString();
/** A smooth closed SVG path through the points (Catmull-Rom as cubic Béziers), centred at (c, c) and scaled by s. */
export function pathD(p: Pt[], c: number, s: number): string {
  const n = p.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
    if (i === 0) d += `M${fx(c + p1[0] * s)} ${fx(c + p1[1] * s)}`;
    d += `C${fx(c + (p1[0] + (p2[0] - p0[0]) / 6) * s)} ${fx(c + (p1[1] + (p2[1] - p0[1]) / 6) * s)} ${fx(c + (p2[0] - (p3[0] - p1[0]) / 6) * s)} ${fx(c + (p2[1] - (p3[1] - p1[1]) / 6) * s)} ${fx(c + p2[0] * s)} ${fx(c + p2[1] * s)}`;
  }
  return d + "Z";
}

/** A filled ribbon from a midline: `vals` (0..1, oldest first) rise up (dir -1) or hang down (dir 1) by up to `amp`
 *  across width `w`, smoothed with quadratic segments. The voice stage draws RAG above the line and the visitor below. */
export function ribbon(vals: readonly number[], dir: 1 | -1, w: number, mid: number, amp: number): string {
  const n = vals.length, step = w / Math.max(1, n - 1), y = (v: number) => mid + dir * (1 + Math.min(1, Math.max(0, v)) * amp);
  let d = `M0 ${fx(mid)}L0 ${fx(y(vals[0] ?? 0))}`;
  for (let i = 1; i < n; i++) d += `Q${fx((i - 0.5) * step)} ${fx(y(vals[i - 1]))} ${fx(i * step)} ${fx(y(vals[i]))}`;
  return `${d}L${fx(w)} ${fx(mid)}Z`;
}

/** Folds byte frequency data (0..255, dB-scaled) into `n` bands of 0..1, with the quiet floor cut off so room noise
 *  reads as nothing. Bands widen toward the top, as hearing does. */
export function bands(bins: ArrayLike<number>, n: number, out: number[] = new Array(n).fill(0)): number[] {
  const len = bins.length;
  if (!len) { out.fill(0); return out; }
  for (let b = 0; b < n; b++) {
    const lo = Math.floor(len * (b / n) ** 1.6), hi = Math.max(lo + 1, Math.floor(len * ((b + 1) / n) ** 1.6));
    let sum = 0;
    for (let i = lo; i < hi && i < len; i++) sum += bins[i];
    const v = sum / (hi - lo) / 255;
    out[b] = Math.min(1, Math.max(0, (v - 0.38) / 0.5));
  }
  return out;
}

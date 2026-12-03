// Liquid Smear, the White Relief name's physics, kept pure so it can be tested (smear.test.ts). The letters are wet
// plaster: wherever the pointer travels through them, each letter's material is carried along the pointer's path (a
// smear vector per letter, in px), neighbours on the same line pull on each other like a viscous liquid, and every
// smear heals back toward the letter's own place over a few seconds. name-fx.tsx turns a smear into a dragged glyph
// with a thinning trail behind it.

/** A letter's rest centre (page px) and its smear (px). */
export type Wet = { cx: number; cy: number; sx: number; sy: number };
/** Tuning, in px of the name's font size (fs) where it is a distance. */
export type SmearFeel = { reach: number; gain: number; max: number; viscosity: number; heal: number };

export const SMEAR: SmearFeel = {
  reach: 0.62, // the brush's radius, in fs
  gain: 0.85, // how much of the pointer's travel a letter right under it takes up
  max: 0.85, // the longest a smear may get, in fs
  viscosity: 2.6, // 1/s: how fast neighbours on a line even out
  heal: 0.95, // 1/s: how fast a smear relaxes (about three seconds to all but vanish)
};

/** Advances every letter by `dt` seconds. `move` is the pointer's travel since the last frame and `at` where it is
 *  now (page px; null when the pointer is away). Returns the largest smear left, in px, so the caller knows when the
 *  name has healed. */
export function smearStep(ws: Wet[], at: { x: number; y: number } | null, move: [number, number], dt: number, fs: number, f: SmearFeel = SMEAR): number {
  dt = Math.min(dt, 1 / 20); // a dropped frame must not tear the liquid
  const reach = f.reach * fs, max = f.max * fs;
  const travel = Math.hypot(move[0], move[1]);
  if (at && travel > 0.01) {
    // the brush runs along the pointer's path in short steps, so a fast flick still carries every letter it crossed
    const steps = Math.min(12, Math.ceil(travel / (reach * 0.35)));
    for (let s = 1; s <= steps; s++) {
      const bx = at.x - move[0] * (1 - s / steps), by = at.y - move[1] * (1 - s / steps);
      for (const w of ws) {
        const d = Math.hypot(w.cx + w.sx * 0.6 - bx, w.cy + w.sy * 0.6 - by); // the brush meets the material where it is now
        if (d >= reach) continue;
        const u = 1 - d / reach, fall = u * u * (3 - 2 * u);
        w.sx += (move[0] / steps) * fall * f.gain;
        w.sy += (move[1] / steps) * fall * f.gain;
        const m = Math.hypot(w.sx, w.sy);
        if (m > max) { w.sx *= max / m; w.sy *= max / m; }
      }
    }
  }
  // viscosity: each letter leans toward its neighbours on the same line, then everything heals a little
  const nu = 1 - Math.exp(-dt * f.viscosity), keep = Math.exp(-dt * f.heal);
  const ox = ws.map((w) => w.sx), oy = ws.map((w) => w.sy);
  let most = 0;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    let ax = 0, ay = 0, n = 0;
    for (const j of [i - 1, i + 1]) {
      const v = ws[j];
      if (!v || Math.abs(v.cy - w.cy) > fs * 0.5) continue; // the next letter on another line is not a neighbour
      ax += ox[j]; ay += oy[j]; n++;
    }
    let sx = ox[i], sy = oy[i];
    if (n) { sx += (ax / n - sx) * nu * 0.5; sy += (ay / n - sy) * nu * 0.5; }
    w.sx = sx * keep; w.sy = sy * keep;
    if (Math.abs(w.sx) + Math.abs(w.sy) < 0.05) w.sx = w.sy = 0;
    most = Math.max(most, Math.hypot(w.sx, w.sy));
  }
  return most;
}

/** How a smear shows: the glyph is carried part of the way (`gx`, `gy`), stretched along the smear by `m` (0..1)
 *  at angle `a` (deg), and wet by `wet` (0..1, darker and glossier). */
export function look(sx: number, sy: number, fs: number): { gx: number; gy: number; a: number; m: number; wet: number } {
  const len = Math.hypot(sx, sy);
  return { gx: sx * 0.6, gy: sy * 0.6, a: (Math.atan2(sy, sx) * 180) / Math.PI, m: Math.min(1, len / (fs * 0.6)), wet: Math.min(1, len / (fs * 0.18)) };
}

/** The trail as a CSS text-shadow list: copies of the glyph strung from the glyph back to its rest place (the shadows
 *  are offsets from the dragged glyph), wet near the glyph and thinning to milky plaster at the tail. Empty when the
 *  smear is too short to show. `ink` and `milk` are "r, g, b" strings. */
export function trail(gx: number, gy: number, fs: number, ink: string, milk: string): string {
  const len = Math.hypot(gx, gy);
  const n = Math.min(9, Math.round(len / (fs * 0.045)));
  if (n < 1) return "";
  const out: string[] = [];
  for (let j = 1; j <= n; j++) {
    const t = j / n; // 0 at the glyph, 1 at its rest place
    const a = (0.92 - 0.62 * t).toFixed(2), b = (fs * 0.012 * t).toFixed(1);
    out.push(`${(-gx * t).toFixed(1)}px ${(-gy * t).toFixed(1)}px ${b}px rgba(${t < 0.45 ? ink : milk}, ${a})`);
  }
  return out.join(", ");
}

/** Pure physics for Elastic Type (components/site/fx/elastic): each letter of a grabbed section title is a damped
 *  spring. A drag pulls a Gaussian patch of the word (the side behind the grab stretches, the side ahead bunches, like a
 *  band pinned at both ends); letting go snaps it back with overshoot. Every letter is deformed by its own velocity
 *  (stretched along its travel) and by the strain between its neighbours (stretch and shear along the word). */

export type Letter = {
  cx: number; cy: number; // resting centre (document px)
  x: number; y: number; vx: number; vy: number; // offset from rest and its velocity
  tx: number; ty: number; // where the spring pulls the offset
  k: number; c: number; // stiffness and damping
  kick: number; // when > 0: the time (ms) this letter hops
};

export const K_SNAP = 170, C_SNAP = 7.5; // after a release: a rubber snap with two or three wobbles
export const K_DRAG = 720, C_DRAG = 30; // while held: stiff, so the word follows the hand with a hint of lag
export const K_HOP = 150, C_HOP = 11; // a tap's hop: one overshoot and done

/** A resting letter at (cx, cy). */
export const letter = (cx: number, cy: number): Letter => ({ cx, cy, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, k: K_SNAP, c: C_SNAP, kick: 0 });

/** Clamps v into [a, b]. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Integrates every letter's spring for dt seconds; two semi-implicit Euler substeps keep the stiff drag spring stable.
 *  A letter whose hop time has come gets an upward kick of `hop` px/s first. */
export function step(ls: Letter[], dt: number, now: number, hop: number) {
  const h = dt / 2;
  for (const L of ls) {
    if (L.kick && now >= L.kick) { L.vy -= hop; L.kick = 0; }
    for (let s = 0; s < 2; s++) {
      const ax = -L.k * (L.x - L.tx) - L.c * L.vx, ay = -L.k * (L.y - L.ty) - L.c * L.vy;
      L.vx += ax * h; L.vy += ay * h; L.x += L.vx * h; L.y += L.vy * h;
    }
  }
}

/** The share of a drag that letter L feels when the word is grabbed at document x `gx`: a Gaussian about a third of
 *  the word wide (never narrower than about half a letter), 1 at the grab. */
export function weight(ls: Letter[], L: Letter, gx: number, fs: number): number {
  const n = ls.length, wordW = n > 1 ? Math.abs(ls[n - 1].cx - ls[0].cx) : fs;
  const sg = Math.max(fs * 0.45, wordW * 0.34), d = (L.cx - gx) / sg;
  return Math.exp(-0.5 * d * d);
}

/** Rubber that stiffens the further it goes: the pull (dx, dy) is squashed by tanh so it never passes `lim` px. */
export function rubber(dx: number, dy: number, lim: number): [number, number] {
  const d = Math.hypot(dx, dy);
  if (d < 0.01) return [dx, dy];
  const k = (lim * Math.tanh(d / lim)) / d;
  return [dx * k, dy * k];
}

/** Aims every letter at the pulled shape for a drag of (dx, dy) grabbed at gx, and stiffens the springs for holding. */
export function pull(ls: Letter[], dx: number, dy: number, gx: number, fs: number) {
  const [px, py] = rubber(dx, dy, Math.max(48, fs * 1.5));
  for (const L of ls) { const w = weight(ls, L, gx, fs); L.tx = px * w; L.ty = py * w; L.k = K_DRAG; L.c = C_DRAG; }
}

/** Lets go: every letter springs home with the looser snap. */
export function release(ls: Letter[]) {
  for (const L of ls) { L.tx = 0; L.ty = 0; L.k = K_SNAP; L.c = C_SNAP; }
}

/** Sends a hop through the word outward from letter `from`, one letter every 45ms. */
export function hopFrom(ls: Letter[], from: number, now: number) {
  ls.forEach((L, j) => { L.tx = 0; L.ty = 0; L.k = K_HOP; L.c = C_HOP; L.kick = now + Math.abs(j - from) * 45 + 1; });
}

/** Index of the letter whose rest centre is nearest document x `gx`. */
export function nearest(ls: Letter[], gx: number): number {
  let best = 0, bd = Infinity;
  ls.forEach((L, j) => { const d = Math.abs(L.cx - gx); if (d < bd) { bd = d; best = j; } });
  return best;
}

/** Letter i's 2D matrix [a, b, c, d] (CSS matrix order) and its strain 0-1: the neighbour strain F = [[1+gx, 0],
 *  [gy, sy]] (area kept: a stretched letter thins) composed with a stretch along the direction of travel. */
export function deform(ls: Letter[], i: number): { m: [number, number, number, number]; strain: number } {
  const n = ls.length, L = ls[i], a = ls[i > 0 ? i - 1 : i], b = ls[i < n - 1 ? i + 1 : i];
  const span = b.cx - a.cx;
  let gx = 0, gy = 0;
  if (span > 1) { gx = (b.x - a.x) / span; gy = (b.y - a.y) / span; }
  gx = clamp(gx, -0.5, 1.1); gy = clamp(gy, -1.2, 1.2);
  const sy = 1 / Math.sqrt(Math.max(0.4, 1 + gx));
  const sp = Math.hypot(L.vx, L.vy), va = 1 + Math.min(0.6, sp / 7000), vb = 1 / Math.sqrt(va);
  let m11 = 1, m12 = 0, m22 = 1;
  if (sp > 1) { const c = L.vx / sp, s = L.vy / sp; m11 = va * c * c + vb * s * s; m12 = (va - vb) * c * s; m22 = va * s * s + vb * c * c; }
  const A = m11 * (1 + gx) + m12 * gy, B = m12 * (1 + gx) + m22 * gy, C = m12 * sy, D = m22 * sy;
  return { m: [A, B, C, D], strain: clamp((Math.abs(gx) + Math.abs(gy) * 0.6) * 1.4 + sp / 9000, 0, 1) };
}

/** True once every letter is home, still, and has no hop pending. */
export function settled(ls: Letter[]): boolean {
  for (const L of ls) if (L.kick || Math.abs(L.x - L.tx) > 0.15 || Math.abs(L.y - L.ty) > 0.15 || Math.abs(L.vx) > 2 || Math.abs(L.vy) > 2) return false;
  return true;
}

/** The character a text-transform actually draws, so a one-letter copy looks like the original: capitalize only
 *  upper-cases a letter that starts a word. */
export function shown(ch: string, transform: string, wordStart: boolean): string {
  if (transform === "uppercase") return ch.toUpperCase();
  if (transform === "lowercase") return ch.toLowerCase();
  if (transform === "capitalize" && wordStart) return ch.toUpperCase();
  return ch;
}

/** Which way a touch gesture is going after moving (dx, dy): "drag" once it is clearly sideways, "scroll" once it is
 *  clearly vertical, "" while it is still too small to tell. A vertical swipe always stays the page's scroll. */
export function touchIntent(dx: number, dy: number, slop = 10): "drag" | "scroll" | "" {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ay > slop && ay >= ax) return "scroll";
  if (ax > slop && ax > ay * 1.3) return "drag";
  return "";
}

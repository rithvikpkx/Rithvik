// Departures: the split-flap mechanics, kept pure so they can be tested. A cell shows one character; to change it,
// the cell falls through the drum of characters in order (a long run skips a few so no cell spins for seconds), one
// flap at a time: the top half of the old card folds down on the hinge (phase 0 to .5), then the bottom half of the
// new card lands (.5 to 1). `pose` turns that phase into what the DOM draws: which glyph sits on each static half,
// which glyph rides the moving flap, its angle and how much light it catches.

/** The drum, in the order the flaps fall. Anything else on the page flips straight to itself in one step. */
export const CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&+-:.'";
/** Seconds one flap takes to fall, before a cell's own small variation. */
export const STEP = 0.075;

/** One cell: the character showing, the characters still to fall through, the current flap's phase (0..1), a wait
 *  before it starts, and its own flap time (cells differ a little, so a row never moves in lockstep). */
export type Cell = { cur: string; q: string[]; t: number; wait: number; dur: number };

/** What a cell draws this frame. `a` is on the static bottom half, `b` on the static top half, `f` on the moving
 *  flap; `half` is which half the flap is (null: at rest), `angle` its rotateX in degrees, `light` its brightness. */
export type Pose = { a: string; b: string; f: string; half: "t" | "b" | null; angle: number; light: number };

/** A resting cell showing `ch`; `salt` varies its flap time by a few milliseconds. */
export const cell = (ch: string, salt = 0): Cell => ({ cur: ch, q: [], t: 0, wait: 0, dur: STEP + (Math.abs(salt) % 5) * 0.004 });

/** The characters a cell falls through to get from `from` to `to`, ending on `to` (empty when already there). A long
 *  run is thinned to at most `cap` (+0..3 by salt) evenly spaced stops. */
export function route(from: string, to: string, salt = 0, cap = 8): string[] {
  if (from === to) return [];
  const n = CHARS.length, a = CHARS.indexOf(from), b = CHARS.indexOf(to);
  if (a < 0 || b < 0) return [to];
  const dist = (b - a + n) % n, steps = Math.min(dist, cap + (Math.abs(salt) % 4));
  const out: string[] = [];
  for (let k = 1; k <= steps; k++) out.push(CHARS[(a + Math.round((dist * k) / steps)) % n]);
  return out;
}

/** Sends a cell on to `to` from wherever its queue ends; a cell at rest first waits `delay` seconds. */
export function send(c: Cell, to: string, delay = 0, salt = 0): void {
  const from = c.q.length ? c.q[c.q.length - 1] : c.cur;
  const path = route(from, to, salt);
  if (!path.length) return;
  if (!c.q.length) { c.wait = Math.max(0, delay); c.t = 0; }
  c.q.push(...path);
}

/** A brushed flap: falls two characters on and comes back. Ignored while the cell is already moving. */
export function flutter(c: Cell, delay = 0): boolean {
  if (c.q.length) return false;
  const n = CHARS.length, i = Math.max(0, CHARS.indexOf(c.cur));
  c.q.push(CHARS[(i + 1) % n], CHARS[(i + 2) % n], c.cur);
  c.wait = Math.max(0, delay); c.t = 0;
  return true;
}

/** Advances a cell by dt seconds; true while it still has flaps to fall (or is waiting to start). */
export function advance(c: Cell, dt: number): boolean {
  if (!c.q.length) return false;
  if (c.wait > 0) {
    c.wait -= dt;
    if (c.wait > 0) return true;
    dt = -c.wait; c.wait = 0; // the rest of this frame goes to the first flap
  }
  c.t += dt / c.dur;
  while (c.t >= 1 && c.q.length) { c.cur = c.q.shift()!; c.t -= 1; }
  if (!c.q.length) c.t = 0;
  return c.q.length > 0;
}

/** What to draw for a cell right now (see Pose). The falling top half turns away from the light; the landing bottom
 *  half catches it on the way down. */
export function pose(c: Cell): Pose {
  const next = c.q[0];
  if (next === undefined || c.wait > 0) return { a: c.cur, b: c.cur, f: c.cur, half: null, angle: 0, light: 1 };
  const t = Math.min(0.999, Math.max(0, c.t)), s = Math.cos(t * Math.PI);
  if (t < 0.5) return { a: c.cur, b: next, f: c.cur, half: "t", angle: -t * 180, light: 1 - 0.55 * (1 - s) };
  return { a: c.cur, b: next, f: next, half: "b", angle: (1 - t) * 180, light: 1 + 0.25 * (1 + s) };
}

/** A two-digit platform number ("01"). */
export const platform = (n: number) => String(Math.max(0, Math.round(n)) % 100).padStart(2, "0");

// Pure geometry and input maths for the look picker (px, ms). Tested in strip.test.ts.

export const STEP = 64; // one pill (56px) plus the gap under it (8px): centring pill i is scrollTop = i * STEP
export const GAP = 10; // the space between the designs and the palettes in the strip (--sw-gapw in the CSS)
export const CAP_W = 34; // each end cap of the capsule (status lamp, performance switch)
export const MAX_W = 560; // the capsule's widest size
export const WHEEL_STEP = 36; // wheel travel (px) that makes one step
export const WHEEL_GAP = 160; // a pause this long (ms) between wheel events starts a new gesture
export const STEP_HOLD = 260; // after a step, the rest of that notch or flick is the same step (ms)

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** The stripe pitch for a screen `avail` px wide holding `n` looks: 10px, or less (down to 4px) so the strip never
 *  has to scroll. The CSS computes the same from the picker's width; this is the fallback before layout. */
export function fitPitch(avail: number, n: number): number {
  return clamp((Math.min(avail, MAX_W) - 2 * CAP_W - 8 - GAP) / Math.max(1, n), 4, 10);
}

/** The group gap actually drawn: only when there are both designs and palettes. */
export const gapOf = (n: number, nd: number) => (nd > 0 && nd < n ? GAP : 0);

/** One stripe's pitch from the strip's measured width (the gap is not a stripe). */
export const pitchOf = (width: number, n: number, nd: number) => (width - gapOf(n, nd)) / Math.max(1, n);

/** The look under strip-x `v` (0 = the strip's left edge). Stripes tile the strip edge to edge and the group gap goes
 *  to the nearer side, so every x names a look. */
export function indexAt(v: number, n: number, nd: number, pitch: number): number {
  const g = gapOf(n, nd), split = nd * pitch;
  let i: number;
  if (!g || v < split) i = v / pitch;
  else if (v < split + g) i = v < split + g / 2 ? nd - 1 : nd;
  else i = nd + (v - split - g) / pitch;
  return clamp(Math.floor(i), 0, n - 1);
}

/** Strip-x of stripe i's centre. */
export const stripeX = (i: number, n: number, nd: number, pitch: number) => i * pitch + pitch / 2 + (i >= nd ? gapOf(n, nd) : 0);

/** Where the peek chip (width `cw`) sits for a stripe at strip-x `x` in a strip `w` wide: its swatch over the stripe,
 *  hanging left of it on the right half, and kept between the capsule's ends `l` and `r` (strip-relative). */
export function chipLeft(x: number, w: number, cw: number, l: number, r: number): number {
  const at = x > w / 2 ? x + 22 - cw : x - 22;
  return Math.round(clamp(at, l, Math.max(l, r - cw)));
}

/** The pill index the window rests on, read from where it is (never where it was heading). */
export const restIndex = (scrollTop: number, n: number) => clamp(Math.round(scrollTop / STEP), 0, n - 1);

/** The fields of a wheel event the classifier reads (`wheelDeltaY` is non-standard: Chrome and Safari only). */
export type WheelIn = { deltaMode: number; deltaY: number; deltaX: number; wheelDeltaY?: number };

/** True for a trackpad (or other smooth) wheel: Chrome and Safari report wheelDeltaY as -3x deltaY for it;
 *  elsewhere small pixel deltas say the same. */
export function smoothWheel(e: WheelIn): boolean {
  if (e.deltaMode) return false;
  return e.wheelDeltaY ? Math.abs(e.wheelDeltaY) === Math.abs(e.deltaY) * 3 : Math.abs(e.deltaY) < 50;
}

/** One wheel gesture in progress: accumulated travel, last event time, last magnitude, direction, and whether it stepped. */
export type WheelState = { acc: number; t: number; last: number; dir: number; done: boolean };
export const wheelState = (): WheelState => ({ acc: 0, t: 0, last: 0, dir: 0, done: false });

/** Feeds one wheel event into `w` and returns the step it makes (-1, 0 or 1): one pill per mouse notch, one per
 *  trackpad flick. `stepAt` is when the picker last stepped (by any means), so a held key and a wheel do not race. */
export function wheelTick(w: WheelState, e: WheelIn, now: number, stepAt: number): -1 | 0 | 1 {
  const d = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 200 : 1), a = Math.abs(d), dir = d > 0 ? 1 : -1;
  if (!d || a <= Math.abs(e.deltaX || 0)) return 0; // sideways
  if (now - w.t > WHEEL_GAP || dir !== w.dir) { w.acc = 0; w.last = 0; w.done = false; } // a new gesture, or a change of direction
  w.t = now; w.dir = dir;
  // a trackpad that has stepped once coasts on its momentum: only a fresh push (deltas rising again) may step again
  const coast = w.done && smoothWheel(e) && !(a > w.last * 1.5 + 2);
  w.last = a;
  if (coast || now - stepAt < STEP_HOLD) return 0;
  w.acc += d;
  if (Math.abs(w.acc) < WHEEL_STEP) return 0;
  w.acc = 0; w.done = true;
  return dir;
}

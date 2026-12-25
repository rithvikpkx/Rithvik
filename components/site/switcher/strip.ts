// Pure geometry for the look picker's stripe bar (px). Tested in strip.test.ts.

export const GAP = 10; // the space between the designs and the palettes in the strip (--sw-gapw in the CSS)
export const CAP_W = 34; // each end cap of the capsule (status lamp, performance switch)
export const MAX_W = 560; // the capsule's widest size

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

// The desert wind behind the Bent Letters name, kept pure so it can be tested. The wind is the curl of a slowly
// drifting stream function (sums of nested sines), so it is divergence-free: letters bend and ripple along it without
// bunching up. The pointer adds a vortex, a rotation about itself that fades with distance and turns the way the
// pointer is moving. Positions are in em of the name's font size, so a phone and a desktop bend alike.

/** Stream function of the ambient wind at (x, y) em and time t seconds. */
export function psi(x: number, y: number, t: number): number {
  return 0.55 * Math.sin(0.62 * x + 0.6 * t + 1.6 * Math.sin(0.9 * y - 0.35 * t))
    + 0.4 * Math.sin(1.9 * y - 0.45 * t + 1.2 * Math.sin(0.5 * x + 0.27 * t))
    + 0.22 * Math.sin(1.1 * (x + y) + 0.8 * t)
    + 0.1 * Math.sin(1.9 * x - 1.1 * t + 2 * Math.sin(1.5 * y + 0.5 * t)); // the fine ripple between neighbouring letters
}

const E = 0.02;

/** The wind's velocity at a point: the curl of psi, (dpsi/dy, -dpsi/dx). */
export function wind(x: number, y: number, t: number): [number, number] {
  return [(psi(x, y + E, t) - psi(x, y - E, t)) / (2 * E), (psi(x - E, y, t) - psi(x + E, y, t)) / (2 * E)];
}

/** How much the wind turns at a point (half its vorticity, radians per unit of bend): what rotates a letter in place. */
export function spin(x: number, y: number, t: number): number {
  const h = 0.12, [, vyR] = wind(x + h, y, t), [, vyL] = wind(x - h, y, t), [vxD] = wind(x, y + h, t), [vxU] = wind(x, y - h, t);
  return ((vyR - vyL) - (vxD - vxU)) / (4 * h);
}

/** The pointer's vortex: the offset a point at (dx, dy) from the pointer takes when turned by `swirl` radians at the
 *  centre, fading with distance over `reach` (all in em). Returns [offset x, offset y, the turn at that point]. */
export function vortex(dx: number, dy: number, swirl: number, reach = 1.25): [number, number, number] {
  const a = swirl * Math.exp(-(dx * dx + dy * dy) / (reach * reach)), c = Math.cos(a), s = Math.sin(a);
  return [c * dx - s * dy - dx, s * dx + c * dy - dy, a];
}

/** Which way, and how hard, the vortex wants to turn for a pointer moving at vx px/ms: moving right turns it
 *  clockwise, a resting pointer keeps a small eddy the way it last turned. */
export function swirlFor(vx: number, speed: number, last: number): number {
  if (speed < 0.05) return 0.22 * Math.sign(last || 1);
  return Math.min(0.9, 0.2 + speed * 0.4) * (vx < 0 ? -1 : 1); // capped at about fifty degrees: a letter turns, it never flips
}

/** The pose every letter holds when the air is still: a gentle bend along the line, so the name reads as lettered by
 *  hand even with no motion at all. fx.css writes the same formula with CSS `sin()` for the server render. */
export function restPose(i: number): { rot: number; y: number } {
  return { rot: Math.sin(i * 0.9 + 0.4) * 2.2, y: Math.sin(i * 0.63) * 0.022 };
}

export type Bend = { x: number; y: number; rot: number; skew: number };

/** One letter's bend: its rest pose plus `amp` (0..1, how hard the wind is blowing) of the ambient wind and of the
 *  pointer's vortex. (x, y): the letter's place in em; ptr: the pointer's, or null. Offsets come back in em, turns in
 *  degrees. */
export function bend(i: number, x: number, y: number, t: number, amp: number, ptr: { x: number; y: number; swirl: number } | null): Bend {
  const rest = restPose(i);
  if (amp <= 0) return { x: 0, y: rest.y, rot: rest.rot, skew: 0 };
  const [vx, vy] = wind(x, y, t);
  let ox = vx * 0.085, oy = vy * 0.085, rot = spin(x, y, t) * 9;
  if (ptr) {
    const [px, py, a] = vortex(x - ptr.x, y - ptr.y, ptr.swirl);
    ox += px; oy += py; rot += (a * 180) / Math.PI;
  }
  return { x: ox * amp, y: rest.y + oy * amp, rot: rest.rot + rot * amp, skew: -vx * 7 * amp };
}

/** The extrusion's lean (em): down and to the right at rest, swinging away from the pointer as if the eye followed it.
 *  (lx, ly): the pointer's place across the name, -1..1 from its centre; amp as above. */
export function lean(lx: number, ly: number, amp: number): [number, number] {
  return [0.055 - lx * 0.04 * amp, 0.085 - ly * 0.035 * amp];
}

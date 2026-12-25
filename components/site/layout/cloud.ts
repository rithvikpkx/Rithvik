// The contact cloud's physics: four buttons that orbit a common centre on slightly different loops, each pulled
// to its moving home by a soft spring, pushed apart so none overlap, and drawn toward the pointer. Pure maths (no DOM),
// so node:test can check it. Units are CSS px inside a W x H box.
//
// Two shapes share it. Without a hole (the Contact section) the loops fill the box. With a hole (the hero portrait)
// the buttons circle that disc, the photo, on a ring just clear of it, and are never allowed onto it.

export type Body = { x: number; y: number; vx: number; vy: number };
/** A disc the buttons orbit and never cover (the portrait photo): its centre and radius, in box px. */
export type Hole = { x: number; y: number; r: number };
export type Box = { w: number; h: number; size: number; hole?: Hole }; // size = a button's diameter

const N = 4;
const SPEED = [0.17, 0.13, 0.2, 0.15]; // rad/s: the loops differ, so the formation slowly rearranges itself
const LOOP = [1, 0.78, 0.92, 0.7]; // each button's share of the orbit radius
const PHASE = [0.8, 0.8 + Math.PI / 2, 0.8 + Math.PI, 0.8 + (3 * Math.PI) / 2];
const K = 15, C = 5; // spring and damper: soft, under-damped
const REPEL = 70; // how hard two buttons that touch push apart
const PULL = 11; // how hard the pointer draws a button in (the home spring is K)

// around a hole: the four start on the diagonals (GitHub top left, then clockwise) and turn together, slowly
const RING_PHASE = [-0.75 * Math.PI, -0.25 * Math.PI, 0.25 * Math.PI, 0.75 * Math.PI];
const RING_SPEED = 0.09; // rad/s; one shared speed, so the buttons keep their spacing instead of catching each other up
const SWAY = 0.12; // rad: each button's own drift along the ring, small enough that neighbours never meet
const GAP = 10; // clear air between the photo's rim and a button's edge on the ring
const CLEAR = 2; // the hard limit: a button may lean in this close to the rim, never closer

/** The radii a button may use around the hole: `lo` is the hard limit, the ring sits at `base` and breathes by `band`. */
function ring({ w, h, size, hole }: Box & { hole: Hole }) {
  const half = size / 2, lo = hole.r + half + CLEAR;
  const hi = Math.min(hole.x, w - hole.x, hole.y, h - hole.y) - half - 2; // the farthest out that stays in the box
  const base = Math.max(lo, Math.min(hole.r + GAP + half, hi)); // a tight box squeezes the gap before the photo
  return { lo, base, band: Math.max(0, hi - base) };
}

/** Where button `i` wants to be at time `t`: a loop around the box centre plus a slow bob, or with a hole, a place on
 *  the ring around it. t = 0 is the neat still arrangement. */
export function home(i: number, t: number, box: Box): [number, number] {
  const { w, h, size, hole } = box, ease = Math.min(1, t); // the wobble fades in, so t = 0 is exactly the still
  if (hole) {
    const { base, band } = ring({ ...box, hole });
    const a = RING_PHASE[i] + RING_SPEED * t + SWAY * Math.sin(t * 0.5 + i * 1.9) * ease;
    const r = base + band * (0.5 + 0.5 * Math.sin(t * 0.7 + i * 2.1) * ease); // breathes in and out within the band
    return [hole.x + r * Math.cos(a), hole.y + r * Math.sin(a)];
  }
  const rx = Math.max(0, w / 2 - size * 0.9) * LOOP[i], ry = Math.max(0, h / 2 - size * 0.8) * LOOP[i];
  const a = PHASE[i] + SPEED[i] * t;
  return [w / 2 + rx * Math.cos(a), h / 2 + ry * Math.sin(a) + 7 * Math.sin(t * 0.9 + i * 1.7) * ease];
}

/** The still arrangement (reduced motion, performance mode, first paint). */
export function rest(box: Box): Body[] {
  return Array.from({ length: N }, (_, i) => { const [x, y] = home(i, 0, box); return { x, y, vx: 0, vy: 0 }; });
}

/** Advances every body by `dt` seconds at time `t`; `pointer` (box coords or null) draws nearby buttons toward it. */
export function step(bs: Body[], t: number, dt: number, box: Box, pointer: [number, number] | null): void {
  const min = box.size * 1.28, r = box.size / 2, hole = box.hole;
  // a pointer over the photo itself leaves the buttons alone: otherwise all four would crowd its rim
  if (pointer && hole && Math.hypot(pointer[0] - hole.x, pointer[1] - hole.y) < hole.r) pointer = null;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i], [hx, hy] = home(i, t, box);
    let ax = K * (hx - b.x) - C * b.vx, ay = K * (hy - b.y) - C * b.vy;
    for (let j = 0; j < bs.length; j++) {
      if (j === i) continue;
      const dx = b.x - bs[j].x, dy = b.y - bs[j].y, d = Math.hypot(dx, dy) || 0.001;
      if (d < min) { const f = ((min - d) * REPEL) / d; ax += dx * f; ay += dy * f; }
    }
    if (pointer) {
      // a pull that fades with distance and vanishes at the cursor, so a button leans in without jittering under it
      const dx = pointer[0] - b.x, dy = pointer[1] - b.y, d = Math.hypot(dx, dy), reach = box.size * 3.2;
      if (d < reach) { const f = PULL * (1 - d / reach); ax += dx * f; ay += dy * f; }
    }
    b.vx += ax * dt; b.vy += ay * dt;
  }
  const lo = hole ? ring({ ...box, hole }).lo : 0;
  for (const b of bs) {
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.x = Math.min(box.w - r, Math.max(r, b.x)); b.y = Math.min(box.h - r, Math.max(r, b.y)); // never leave the box
    if (!hole) continue;
    // last, so it wins over the box: never onto the face. Pushed back out to the limit, its inward speed dropped.
    const dx = b.x - hole.x, dy = b.y - hole.y, d = Math.hypot(dx, dy) || 0.001;
    if (d >= lo) continue;
    const ux = dx / d, uy = dy / d, vr = b.vx * ux + b.vy * uy;
    b.x = hole.x + ux * lo; b.y = hole.y + uy * lo;
    if (vr < 0) { b.vx -= vr * ux; b.vy -= vr * uy; }
  }
}

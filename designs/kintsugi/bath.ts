/** Suminagashi (floating-ink marbling) as a short list of invertible operations, after Lu & Jaffer's mathematical
 *  marbling: an ink drop pushes everything outward (area-preserving), a comb stroke shears along its direction, a
 *  swirl turns the water less the further out it is. Nothing is simulated or stored in a texture: the shader walks the
 *  list backwards from each pixel until it lands inside a drop. Units are "bath units": the host's height is 1, y up
 *  (gl_FragCoord / u_res.y), so x runs to the aspect. Old drops fade to clear water before they are retired, so the
 *  list rolls forever without a visible pop. Pure: no DOM, tested in bath.test.ts. */

/** Operations the shader can walk; the GLSL `NOPS` in meta.ts must match (two vec4 each: u_a, u_b). */
export const NOPS = 40;
/** Ink indices (the shader's `inkOf`): clear water, sumi, indigo, beni red, gold lacquer. */
export const INK = { water: 0, sumi: 1, indigo: 2, beni: 3, gold: 4 } as const;

type Base = { x: number; y: number; grow: number; born: number };
export type Drop = Base & { t: 0; r: number; ink: number; dens: number; fade: number; fadeV: number };
export type Comb = Base & { t: 1; mx: number; my: number; amt: number; fall: number; reach: number };
export type Swirl = Base & { t: 2; ang: number; fall: number };
export type Op = Drop | Comb | Swirl;
export type Bath = { ops: Op[]; queue: Op[] };

/** An ink drop of radius `r` at (x, y); `grow` ms to spread to full size. */
export const drop = (x: number, y: number, r: number, ink: number, dens: number, grow = 900): Drop =>
  ({ t: 0, x, y, r, ink, dens, grow, fade: 1, fadeV: 0, born: 0 });
/** A comb stroke through (x, y) along unit (mx, my): `amt` of shear, `fall` its falloff across, `reach` along. */
export const comb = (x: number, y: number, mx: number, my: number, amt: number, fall: number, reach: number, grow = 0): Comb =>
  ({ t: 1, x, y, mx, my, amt, fall, reach, grow, born: 0 });
/** A swirl about (x, y): `ang` radians at the centre, weakening past `fall`. */
export const swirl = (x: number, y: number, ang: number, fall: number, grow = 2200): Swirl =>
  ({ t: 2, x, y, ang, fall, grow, born: 0 });

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Queues an operation (it enters the list when there is room). `instant` (calm visitors): it lands at once, full
 *  size, and the oldest ops are simply dropped, since there are no fades to wait for. */
export function add(b: Bath, op: Op, now: number, instant = false): void {
  op.born = now;
  if (instant) { op.grow = 0; b.ops.push(op); while (b.ops.length > NOPS) b.ops.shift(); }
  else b.queue.push(op);
}

/** Advances growth and fades by `dt` seconds, retires invisible ops from the front and admits queued ones. True while
 *  anything still moves (the caller keeps asking for frames until it is false). */
export function step(b: Bath, now: number, dt: number): boolean {
  let moving = false;
  // the oldest op can go once it no longer shows: a comb or swirl at the front only moves clean water,
  // and a faded drop at the front is clean water
  while (b.ops.length && (b.ops[0].t !== 0 || (b.ops[0] as Drop).fade <= 0)) b.ops.shift();
  if (b.ops.length + b.queue.length > NOPS - 8 && b.ops.length) {
    const o = b.ops[0] as Drop, waiting = b.queue.length > 0 && b.ops.length >= NOPS;
    o.fadeV = Math.max(o.fadeV, waiting ? 6 : 0.8); // the oldest ring dissolves; quickly if a stroke is waiting
  }
  for (const o of b.ops) if (o.t === 0 && o.fadeV) { o.fade = Math.max(0, o.fade - o.fadeV * dt); moving = true; }
  while (b.queue.length && b.ops.length < NOPS) { const o = b.queue.shift()!; o.born = now; b.ops.push(o); }
  if (b.queue.length) moving = true;
  for (const o of b.ops) if (o.grow && now - o.born < o.grow) moving = true;
  return moving;
}

/** Packs the ops, with their current growth, into the shader's two arrays (4 floats each per op) and returns the count.
 *  A: (x, y, r | mx | 0, type). B: drop (ink, density, fade, 0), comb (my, amount, falloff, reach), swirl (angle, falloff, 0, 0). */
export function pack(b: Bath, now: number, A: Float32Array, B: Float32Array): number {
  A.fill(0); B.fill(0);
  const n = Math.min(b.ops.length, NOPS, A.length / 4);
  for (let i = 0; i < n; i++) {
    const o = b.ops[i], g = o.grow ? Math.min(1, Math.max(0, (now - o.born) / o.grow)) : 1, j = i * 4;
    if (o.t === 0) { A.set([o.x, o.y, Math.max(1e-4, o.r * outCubic(g)), 0], j); B.set([o.ink, o.dens, o.fade, 0], j); }
    else if (o.t === 1) { A.set([o.x, o.y, o.mx, 1], j); B.set([o.my, o.amt * ease(g), o.fall, o.reach], j); }
    else { A.set([o.x, o.y, 0, 2], j); B.set([o.ang * ease(g), o.fall, 0, 0], j); }
  }
  return n;
}

/** A designed starting bath for an `asp` wide host (tuned on a CPU port of the shader): a well of rings to the right of
 *  the copy, a swirl turning it into a spiral, a smaller well low on the left with one drop of beni and one of gold,
 *  and one comb pass. Deterministic, so the lite still is always the same picture. */
export function seed(asp: number): Op[] {
  let r = 7;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const out: Op[] = [];
  const put = (o: Op) => { o.born = -1e6; o.grow = 0; out.push(o); };
  const well = (x: number, y: number, seq: [number, number][]) =>
    seq.forEach(([ink, dens]) => put(drop(x, y, ink ? 0.05 + rnd() * 0.02 : 0.065 + rnd() * 0.025, ink, dens)));
  const { water: W, sumi: S, indigo: I, beni: R, gold: G } = INK;
  well(asp * 0.72, 0.52, [[W, 1], [S, 0.8], [W, 1], [S, 0.45], [W, 1], [S, 0.65], [W, 1], [I, 0.55], [W, 1], [S, 0.35], [W, 1], [S, 0.75], [W, 1], [S, 0.5], [W, 1], [S, 0.85]]);
  put(swirl(asp * 0.72 - 0.16, 0.62, 2.6, 0.2));
  well(asp * 0.3, 0.16, [[W, 1], [S, 0.7], [W, 1], [R, 0.6], [W, 1], [G, 0.7], [W, 1], [S, 0.8]]);
  put(comb(asp * 0.5, 0.3, 0.9, 0.44, 0.07, 0.05, 0.9));
  return out.slice(-NOPS);
}

/** The starting bath: the seed already in the list, nothing queued. */
export const makeBath = (asp: number): Bath => ({ ops: seed(asp), queue: [] });

// ---- CPU ports of the maps (the shader's are the `back` direction), for tests and for anything placed on the bath ----

/** Applies one op forward to a point (what the water does to a speck of ink already there). */
export function forward(o: Op, p: [number, number]): [number, number] {
  const vx = p[0] - o.x, vy = p[1] - o.y;
  if (o.t === 0) { const d2 = vx * vx + vy * vy || 1e-12, s = Math.sqrt(1 + (o.r * o.r) / d2); return [o.x + vx * s, o.y + vy * s]; }
  if (o.t === 1) {
    const along = vx * o.mx + vy * o.my, perp = Math.abs(vx * o.my - vy * o.mx);
    const k = (o.amt * o.fall) / (perp + o.fall) * Math.exp(-(along * along) / (o.reach * o.reach));
    return [p[0] + o.mx * k, p[1] + o.my * k];
  }
  const th = (o.ang * o.fall) / (Math.hypot(vx, vy) + o.fall), c = Math.cos(th), s = Math.sin(th);
  return [o.x + c * vx - s * vy, o.y + s * vx + c * vy];
}

/** Undoes one op (exact for drops and swirls; a comb's inverse is exact across the stroke and near-exact along it).
 *  A point inside a drop has no pre-image: it is that drop's ink, so this returns null there. */
export function back(o: Op, p: [number, number]): [number, number] | null {
  const vx = p[0] - o.x, vy = p[1] - o.y;
  if (o.t === 0) { const d2 = vx * vx + vy * vy; if (d2 < o.r * o.r) return null; const s = Math.sqrt(1 - (o.r * o.r) / d2); return [o.x + vx * s, o.y + vy * s]; }
  if (o.t === 1) {
    const along = vx * o.mx + vy * o.my, perp = Math.abs(vx * o.my - vy * o.mx);
    const k = (o.amt * o.fall) / (perp + o.fall) * Math.exp(-(along * along) / (o.reach * o.reach));
    return [p[0] - o.mx * k, p[1] - o.my * k];
  }
  const th = -(o.ang * o.fall) / (Math.hypot(vx, vy) + o.fall), c = Math.cos(th), s = Math.sin(th);
  return [o.x + c * vx - s * vy, o.y + s * vx + c * vy];
}

/** What a point of the bath shows: the ink index of the drop it falls in, walking newest-first like the shader,
 *  or -1 for clean bath. */
export function inkAt(ops: Op[], p: [number, number]): number {
  let q: [number, number] = [p[0], p[1]];
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i], n = back(o, q);
    if (!n) return (o as Drop).ink;
    q = n;
  }
  return -1;
}

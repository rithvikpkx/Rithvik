/** Pure model of the Particle Morph toy (components/site/play/Morph.tsx): a sculpture of particles that holds a form
 *  (RK, a chip, a lambda, a frame), bursts apart on a tap and streams back, bottom first, into the next one. Each form
 *  is a 2D mask extruded into a hollow solid, so it reads as an object while the camera sways; a tenth of the
 *  particles are dust orbiting it. Model space: x right, y up, z depth, forms span -1..1. */

export const FORM_NAMES = ["RK", "Chip", "Lambda", "Frame"] as const;
export const THICK = 0.16; // half-depth of the extruded solid

/** A small seeded PRNG, so every mount builds the same sculptures. */
export function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One form: n points (x, y, z) and each point's height 0-1, which staggers the rebuild from the bottom up. */
export type Form = { pts: Float32Array; rise: Float32Array };

/** Samples n points of an S*S binary mask (1 = inside) as an extruded hollow solid: points sit mostly on the front
 *  and back faces and along the edges (the side walls get the full depth), fitted into -1..1. */
export function sampleMask(fill: Uint8Array, S: number, n: number, rand: () => number): Form {
  let x0 = S, y0 = S, x1 = 0, y1 = 0;
  for (let i = 0; i < S * S; i++) if (fill[i]) { const x = i % S, y = (i / S) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const inner: number[] = [], edge: number[] = [];
  for (let i = 0; i < S * S; i++) {
    if (!fill[i]) continue;
    const x = i % S, y = (i / S) | 0;
    const e = x === 0 || y === 0 || x === S - 1 || y === S - 1 || !fill[i - 1] || !fill[i + 1] || !fill[i - S] || !fill[i + S];
    (e ? edge : inner).push(i);
  }
  const pts = new Float32Array(n * 3), rise = new Float32Array(n);
  if (!edge.length && !inner.length) { for (let i = 0; i < n * 3; i++) pts[i] = (rand() - 0.5) * 1.6; return { pts, rise }; }
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, sc = 2 / Math.max(1, x1 - x0 + 1, y1 - y0 + 1);
  for (let i = 0; i < n; i++) {
    const onEdge = edge.length > 0 && (rand() < 0.42 || !inner.length);
    const pool = onEdge ? edge : inner, p = pool[(rand() * pool.length) | 0];
    const x = ((p % S) + rand() - cx) * sc, y = -(((p / S) | 0) + rand() - cy) * sc;
    const z = onEdge ? (rand() * 2 - 1) * THICK : rand() < 0.82 ? (rand() < 0.5 ? -1 : 1) * THICK * (0.9 + 0.1 * rand()) : (rand() * 2 - 1) * THICK;
    pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = z;
    rise[i] = (y + 1) / 2;
  }
  return { pts, rise };
}

/** Perspective projection of a model point after a yaw (about y) then a pitch (about x): screen offset in model units
 *  (multiply by the scale) and the perspective factor k (bigger = nearer). Morph.tsx inlines the same maths per frame. */
export function project(x: number, y: number, z: number, yaw: number, pitch: number, dist: number): [number, number, number] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const px = cy * x + sy * z, pz = -sy * x + cy * z;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const qy = cp * y - sp * pz, qz = sp * y + cp * pz;
  const k = dist / Math.max(dist + qz, 0.2);
  return [px * k, qy * k, k];
}

/** The whole particle system. P/V: positions and velocities (xyz); mode 1 = streaming toward its target after a
 *  burst (released at `delay`), 0 = held by a spring; o*: the dust's orbit (radius, height, speed, phase). */
export type Sim = {
  N: number; NS: number; P: Float32Array; V: Float32Array; mode: Uint8Array; delay: Float32Array;
  seed: Float32Array; ph: Float32Array; oR: Float32Array; oY: Float32Array; oW: Float32Array; oA: Float32Array;
  forms: Form[]; cur: number; t: number;
};

/** A fresh system of N particles (90% sculpture, 10% dust) that starts as loose dust and streams into form `cur`. */
export function makeSim(N: number, forms: Form[], rand: () => number, cur = 0): Sim {
  const NS = Math.floor(N * 0.9);
  const s: Sim = {
    N, NS, P: new Float32Array(N * 3), V: new Float32Array(N * 3), mode: new Uint8Array(N), delay: new Float32Array(N),
    seed: new Float32Array(N), ph: new Float32Array(N), oR: new Float32Array(N), oY: new Float32Array(N), oW: new Float32Array(N), oA: new Float32Array(N),
    forms, cur, t: 0,
  };
  for (let i = 0; i < N; i++) {
    s.seed[i] = rand(); s.ph[i] = rand() * Math.PI * 2;
    s.oR[i] = 1.15 + rand() * 0.38; s.oY[i] = -0.95 + rand() * 2.1; s.oW[i] = (0.18 + rand() * 0.32) * (rand() < 0.15 ? -1 : 1); s.oA[i] = rand() * Math.PI * 2;
    s.P[i * 3] = (rand() * 2 - 1) * 2.4; s.P[i * 3 + 1] = (rand() * 2 - 1) * 1.3; s.P[i * 3 + 2] = (rand() * 2 - 1) * 1.1;
    s.mode[i] = 1; s.delay[i] = (i < NS ? forms[cur].rise[i] : rand()) * 1.1 + rand() * 0.25 + 0.2;
  }
  return s;
}

/** Where particle i wants to be now: its spot on the current form (with a faint shimmer), or its orbit. */
export function target(s: Sim, i: number, out: number[]) {
  if (i < s.NS) {
    const f = s.forms[s.cur].pts, w = 0.011, a = s.t * (0.9 + s.seed[i]) + s.ph[i];
    out[0] = f[i * 3] + w * Math.sin(a); out[1] = f[i * 3 + 1] + w * Math.cos(a * 1.3); out[2] = f[i * 3 + 2] + w * Math.sin(a * 0.7);
  } else {
    const a = s.oA[i] + s.t * s.oW[i];
    out[0] = Math.cos(a) * s.oR[i]; out[1] = s.oY[i] + 0.08 * Math.sin(s.t * 0.5 + s.ph[i]); out[2] = Math.sin(a) * s.oR[i];
  }
}

const tg = [0, 0, 0];
/** Steps every particle by dt: springs when home, steering streams after a burst, plus a slow swirl that curls loose
 *  particles round the vertical axis. Returns how many sculpture particles are still streaming. */
export function stepSim(s: Sim, dt: number): number {
  s.t += dt;
  const kS = 42, cS = 10, kD = 5, cD = 2.6, maxS = 2.6, damp = Math.exp(-dt * 1.4), steer = Math.min(1, dt * 5), t = s.t;
  let moving = 0;
  for (let i = 0; i < s.N; i++) {
    const o = i * 3;
    const px = s.P[o], py = s.P[o + 1], pz = s.P[o + 2];
    let vx = s.V[o], vy = s.V[o + 1], vz = s.V[o + 2];
    target(s, i, tg);
    const dx = tg[0] - px, dy = tg[1] - py, dz = tg[2] - pz;
    const sw = s.mode[i] ? 0.9 : i >= s.NS ? 0.25 : 0.04;
    vx += (-pz * 0.6 + Math.sin(py * 2.3 + t * 0.7 + s.ph[i]) * 0.5) * sw * dt;
    vy += Math.sin(px * 2.1 - t * 0.6) * 0.35 * sw * dt;
    vz += (px * 0.6 + Math.cos(py * 1.9 + t * 0.5) * 0.5) * sw * dt;
    if (s.mode[i]) {
      if (i < s.NS) moving++;
      if (t < s.delay[i]) { vx *= damp; vy *= damp; vz *= damp; }
      else {
        const d = Math.hypot(dx, dy, dz) || 1e-4, sp = Math.min(maxS, d * 3.4);
        vx += ((dx / d) * sp - vx) * steer; vy += ((dy / d) * sp - vy) * steer; vz += ((dz / d) * sp - vz) * steer;
        if (d < 0.07) s.mode[i] = 0;
      }
    } else if (i < s.NS) {
      vx += (dx * kS - vx * cS) * dt; vy += (dy * kS - vy * cS) * dt; vz += (dz * kS - vz * cS) * dt;
    } else {
      vx += (dx * kD - vx * cD) * dt; vy += (dy * kD - vy * cD) * dt; vz += (dz * kD - vz * cD) * dt;
    }
    s.P[o] = px + vx * dt; s.P[o + 1] = py + vy * dt; s.P[o + 2] = pz + vz * dt;
    s.V[o] = vx; s.V[o + 1] = vy; s.V[o + 2] = vz;
  }
  return moving;
}

/** Bursts the current form outward and queues every particle to stream into form `next`, bottom first. */
export function burst(s: Sim, next: number) {
  s.cur = next;
  const rise = s.forms[next].rise;
  for (let i = 0; i < s.N; i++) {
    const o = i * 3, r = s.seed[(i * 7) % s.N], a = s.ph[i];
    const dx = s.P[o] + Math.cos(a) * 0.35, dy = s.P[o + 1] + 0.25 + Math.sin(a) * 0.35, dz = s.P[o + 2] + (r - 0.5) * 0.8;
    const d = Math.hypot(dx, dy, dz) || 1, sp = i < s.NS ? 1.3 + 1.9 * r : 0.6 * r;
    s.V[o] += (dx / d) * sp; s.V[o + 1] += (dy / d) * sp + 0.35 * r; s.V[o + 2] += (dz / d) * sp;
    if (i < s.NS) { s.mode[i] = 1; s.delay[i] = s.t + 0.45 + rise[i] * 1.05 + r * 0.18; }
  }
}

/** Puts every particle exactly on its target, at rest (the reduced-motion still). */
export function settleSim(s: Sim) {
  for (let i = 0; i < s.N; i++) {
    target(s, i, tg);
    s.P[i * 3] = tg[0]; s.P[i * 3 + 1] = tg[1]; s.P[i * 3 + 2] = tg[2];
    s.V[i * 3] = s.V[i * 3 + 1] = s.V[i * 3 + 2] = 0; s.mode[i] = 0;
  }
}

/** The four forms as polylines in -1..1 (y down), for the Play field's CSS miniature: RK, a chip, a lambda, a frame. */
export const STROKES: [number, number][][][] = [
  [ // R and K
    [[-0.9, 0.8], [-0.9, -0.8], [-0.35, -0.8], [-0.15, -0.6], [-0.15, -0.2], [-0.35, 0], [-0.9, 0]], [[-0.45, 0], [-0.1, 0.8]],
    [[0.2, -0.8], [0.2, 0.8]], [[0.85, -0.8], [0.2, 0.1]], [[0.4, -0.12], [0.9, 0.8]],
  ],
  [ // chip: body, die and pins
    [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5]], [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2], [-0.2, -0.2]],
    ...[-0.3, 0, 0.3].flatMap((p): [number, number][][] => [[[p, -0.5], [p, -0.8]], [[p, 0.5], [p, 0.8]], [[-0.5, p], [-0.8, p]], [[0.5, p], [0.8, p]]]),
  ],
  [ // lambda: hooked top, long leg, short leg
    [[-0.5, -0.8], [-0.25, -0.82], [-0.05, -0.55], [0.55, 0.8]], [[0.1, -0.2], [-0.5, 0.8]],
  ],
  [ // frame: moulding, inner fillet, hanging wire
    [[-0.7, -0.5], [0.7, -0.5], [0.7, 0.75], [-0.7, 0.75], [-0.7, -0.5]], [[-0.45, -0.27], [0.45, -0.27], [0.45, 0.52], [-0.45, 0.52], [-0.45, -0.27]],
    [[-0.4, -0.5], [0, -0.85], [0.4, -0.5]],
  ],
];

/** n points spaced evenly along a set of polylines (the miniature's dots), in order of travel. */
export function sampleStrokes(lines: [number, number][][], n: number): [number, number][] {
  const segs: [number, number, number, number, number][] = [];
  let total = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const len = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    segs.push([l[i - 1][0], l[i - 1][1], l[i][0], l[i][1], len]); total += len;
  }
  const out: [number, number][] = [];
  if (!segs.length) return out;
  let si = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const at = ((k + 0.5) / n) * total;
    while (si < segs.length - 1 && acc + segs[si][4] < at) { acc += segs[si][4]; si++; }
    const [ax, ay, bx, by, len] = segs[si], f = len ? Math.min(1, (at - acc) / len) : 0;
    out.push([ax + (bx - ax) * f, ay + (by - ay) * f]);
  }
  return out;
}

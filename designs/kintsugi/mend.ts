/** Kintsugi's gold mends, as pure data: a seam is a few polylines ("arms") in host fractions (y down) and how much of
 *  it has been gilded. A click breaks the piece where it lands; gold runs out from the blow along the new crack.
 *  `gild` flattens every gilded stretch into the segment list the shader reads (u_a, host fractions, y up). */

export type Pt = [number, number];
export type Seam = { arms: Pt[][]; k: number; dir: 1 | 0 | -1; fixed: boolean };

/** Segments the shader may test per pixel; the GLSL `NOPS` in meta.ts must match. */
export const MAXSEG = 40;
/** Visitor mends at most (the first seam does not count); a fourth lifts the oldest out. Budget: 9 + 3 * 10 <= 40. */
export const MENDS = 3;
const ARM_STEPS = 4, SPUR_STEPS = 2; // per mend: two arms of 4 segments and a spur of 2 = 10 segments
/** Gilding speeds in seam-lengths per second: the first seam runs in slowly, a mend in about a second, a lift is quick. */
const FILL_FIXED = 0.66, FILL = 0.96, LIFT = 3;

/** The seam the piece arrives with. On a wide hero it falls from the top edge between the copy and the portrait and
 *  throws one branch out under the portrait; on a tall one (copy above, portrait below) it crosses just under the copy
 *  (`copyBottom`, a fraction of the height, y down) and runs down the right edge. */
export function firstSeam(aspect: number, copyBottom = 0.5): Pt[][] {
  if (aspect >= 1) return [
    [[0.57, -0.04], [0.6, 0.14], [0.58, 0.31], [0.62, 0.47], [0.6, 0.63], [0.64, 0.8], [0.62, 1.04]],
    [[0.64, 0.8], [0.74, 0.86], [0.86, 0.83], [1.04, 0.9]],
  ];
  const y = Math.min(0.9, Math.max(0.2, copyBottom + 0.02));
  return [
    [[-0.04, y + 0.03], [0.2, y - 0.01], [0.42, y + 0.02], [0.63, y], [0.82, y + 0.03], [1.04, y + 0.01]],
    [[0.82, y + 0.03], [0.88, y + 0.14], [0.93, y + 0.27], [0.96, 1.04]],
  ];
}

/** Breaks the piece at (x, y) (host fractions, y down) on a W x H host: two arms leave the blow in roughly opposite
 *  directions and wander toward the edge, and the first throws a short spur. Steps are taken in px so the crack is
 *  not stretched by the aspect. `rand` returns [0, 1) (Math.random, or a seeded one in tests). */
export function strike(x: number, y: number, W: number, H: number, rand: () => number = Math.random): Pt[][] {
  const th = rand() * Math.PI * 2, s = Math.min(W, H), arms: Pt[][] = [];
  for (let a = 0; a < 2; a++) {
    let hd = th + a * Math.PI + (a ? (rand() - 0.5) * 0.7 : 0), px = x * W, py = y * H;
    const arm: Pt[] = [[x, y]];
    for (let i = 0; i < ARM_STEPS; i++) {
      const step = (0.11 + rand() * 0.08) * s;
      hd += (rand() - 0.5) * 0.9;
      px += Math.cos(hd) * step; py += Math.sin(hd) * step;
      arm.push([px / W, py / H]);
      if (px < -8 || py < -8 || px > W + 8 || py > H + 8) break; // it has run off the piece
    }
    arms.push(arm);
  }
  if (arms[0].length > 2) { // the spur leaves from the first bend of the first arm
    const o = arms[0][1];
    let px = o[0] * W, py = o[1] * H, hd = th + (rand() < 0.5 ? 1.15 : -1.15);
    const arm: Pt[] = [[o[0], o[1]]];
    for (let i = 0; i < SPUR_STEPS; i++) {
      const step = (0.07 + rand() * 0.05) * s;
      hd += (rand() - 0.5) * 0.7;
      px += Math.cos(hd) * step; py += Math.sin(hd) * step;
      arm.push([px / W, py / H]);
    }
    arms.push(arm);
  }
  return arms;
}

/** Adds a mend; past MENDS live ones, the oldest lifts out as the new one goes in. Mutates and returns `seams`. */
export function addMend(seams: Seam[], arms: Pt[][]): Seam[] {
  const live = seams.filter((s) => !s.fixed && s.dir >= 0);
  if (live.length >= MENDS) live[0].dir = -1;
  seams.push({ arms, k: 0, dir: 1, fixed: false });
  return seams;
}

/** Advances every seam by `dt` seconds (gold running in, an old mend lifting out, lifted ones dropped).
 *  True while anything is still moving, so the caller knows to ask for another frame. */
export function advance(seams: Seam[], dt: number): boolean {
  let busy = false;
  for (let i = seams.length - 1; i >= 0; i--) {
    const s = seams[i];
    if (s.dir > 0) { s.k = Math.min(1, s.k + (s.fixed ? FILL_FIXED : FILL) * dt); if (s.k >= 1) s.dir = 0; busy = true; }
    else if (s.dir < 0) { s.k = Math.max(0, s.k - LIFT * dt); if (s.k <= 0) seams.splice(i, 1); busy = true; }
  }
  return busy;
}

const len = (a: Pt, b: Pt, W: number, H: number) => Math.hypot((b[0] - a[0]) * W, (b[1] - a[1]) * H);

/** Writes every gilded stretch of every seam into `out` (4 floats per segment: a.xy, b.xy in host fractions, y up)
 *  and returns how many segments that is (at most `max`). Gold runs outward from where each seam began, eased, so a
 *  segment is whole, cut short, or not there yet; a later arm starts where it leaves the first one. */
export function gild(seams: Seam[], W: number, H: number, out: Float32Array, max = MAXSEG): number {
  let n = 0;
  for (const s of seams) {
    const first = s.arms[0];
    const d0 = s.arms.map((arm, a) => { // distance along the first arm to where this arm branches off it
      if (!a) return 0;
      let l = 0;
      for (let i = 1; i < first.length; i++) {
        if (first[i - 1][0] === arm[0][0] && first[i - 1][1] === arm[0][1]) break;
        l += len(first[i - 1], first[i], W, H);
      }
      return l;
    });
    let total = 0;
    s.arms.forEach((arm, a) => { let l = 0; for (let i = 1; i < arm.length; i++) l += len(arm[i - 1], arm[i], W, H); total = Math.max(total, d0[a] + l); });
    const e = s.k * s.k * (3 - 2 * s.k), reach = e * total;
    s.arms.forEach((arm, a) => {
      let c = d0[a];
      for (let i = 1; i < arm.length && n < max; i++) {
        const A = arm[i - 1], B = arm[i], l = len(A, B, W, H);
        if (reach > c + 0.5 && l > 0.01) {
          const t = Math.min(1, (reach - c) / l);
          out.set([A[0], 1 - A[1], A[0] + (B[0] - A[0]) * t, 1 - (A[1] + (B[1] - A[1]) * t)], n * 4);
          n++;
        }
        c += l;
      }
    });
  }
  return n;
}

/** A small seeded PRNG (mulberry32) so tests, and anything that must match between loads, draw the same cracks. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

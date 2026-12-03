import test from "node:test";
import assert from "node:assert/strict";
import { MAXSEG, MENDS, addMend, advance, firstSeam, gild, seeded, strike, type Seam } from "./mend.ts";
import { INK, NOPS, add, back, comb, drop, forward, inkAt, makeBath, pack, seed, step, swirl, type Bath } from "./bath.ts";
import { cracklePath, crackleUrl, seamPath } from "./crackle.ts";

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
const full = (arms: Seam["arms"], fixed = false): Seam => ({ arms, k: 1, dir: 0, fixed });

test("first seam: wide and tall layouts, polylines that cross the host", () => {
  for (const s of [firstSeam(1.6), firstSeam(0.45, 0.4)]) {
    assert.equal(s.length, 2);
    assert.ok(s.every((arm) => arm.length >= 2));
    const out = new Float32Array(MAXSEG * 4);
    assert.equal(gild([full(s, true)], 1440, 900, out), s.reduce((n, a) => n + a.length - 1, 0));
  }
  // the tall seam crosses just under the copy
  assert.ok(near(firstSeam(0.5, 0.4)[0][1][1], 0.41, 1e-9));
});

test("strike is deterministic for a seed, starts at the blow, and stays within the segment budget", () => {
  const a = strike(0.4, 0.5, 1200, 800, seeded(5)), b = strike(0.4, 0.5, 1200, 800, seeded(5));
  assert.deepEqual(a, b);
  assert.deepEqual(a[0][0], [0.4, 0.5]);
  assert.deepEqual(a[1][0], [0.4, 0.5]);
  const segs = a.reduce((n, arm) => n + arm.length - 1, 0);
  assert.ok(segs <= 10, String(segs));
  // the first seam plus MENDS full mends fit the shader's array
  assert.ok(9 + MENDS * 10 <= MAXSEG);
});

test("gild: nothing at k=0, everything at k=1, a cut-short stretch in between, y flipped for the shader", () => {
  const arms = firstSeam(1.6), out = new Float32Array(MAXSEG * 4);
  assert.equal(gild([{ arms, k: 0, dir: 1, fixed: true }], 1440, 900, out), 0);
  const all = gild([full(arms)], 1440, 900, out);
  assert.equal(all, 9);
  assert.ok(near(out[0], arms[0][0][0], 1e-6) && near(out[1], 1 - arms[0][0][1], 1e-6));
  const half = gild([{ arms, k: 0.5, dir: 1, fixed: true }], 1440, 900, out);
  assert.ok(half > 0 && half < all);
  // never past the budget
  const many: Seam[] = Array.from({ length: 9 }, (_, i) => full(strike(0.1 * i, 0.5, 1000, 700, seeded(i))));
  assert.ok(gild(many, 1000, 700, out) <= MAXSEG);
});

test("mends are capped: a fourth lifts the oldest out, and lifted seams are dropped", () => {
  const seams: Seam[] = [full(firstSeam(1.6), true)];
  for (let i = 0; i < MENDS + 1; i++) addMend(seams, strike(0.5, 0.5, 1000, 700, seeded(i)));
  assert.equal(seams.filter((s) => s.dir === -1).length, 1);
  assert.equal(seams[1].dir, -1); // the oldest visitor mend, never the first seam
  let t = 0;
  while (advance(seams, 1 / 60) && t < 1000) t++;
  assert.equal(seams.length, 1 + MENDS);
  assert.ok(seams.every((s) => s.k === 1 && s.dir === 0));
  assert.equal(advance(seams, 1 / 60), false); // at rest: no frames asked for
});

test("bath: a drop's forward map and its inverse are exact; a swirl's too; a long comb nearly", () => {
  const d = drop(0.8, 0.5, 0.07, INK.sumi, 0.8), s = swirl(0.7, 0.4, 2.3, 0.2), c = comb(0.6, 0.5, 0.6, 0.8, 0.07, 0.05, 50);
  for (const p of [[0.1, 0.2], [0.95, 0.7], [0.8, 0.6], [1.4, 0.05]] as [number, number][]) {
    const fd = back(d, forward(d, p))!, fs = back(s, forward(s, p))!, fc = back(c, forward(c, p))!;
    assert.ok(near(fd[0], p[0], 1e-9) && near(fd[1], p[1], 1e-9));
    assert.ok(near(fs[0], p[0], 1e-9) && near(fs[1], p[1], 1e-9));
    assert.ok(near(fc[0], p[0], 1e-4) && near(fc[1], p[1], 1e-4));
  }
  assert.equal(back(d, [0.8, 0.5]), null); // inside the drop: no pre-image
});

test("inkAt walks newest-first: the newest drop wins at its centre, and pushes an older ring outward", () => {
  const ops = [drop(0.5, 0.5, 0.05, INK.indigo, 1), drop(0.5, 0.5, 0.05, INK.beni, 1)];
  assert.equal(inkAt(ops, [0.5, 0.5]), INK.beni);
  assert.equal(inkAt(ops, [0.5 + 0.06, 0.5]), INK.indigo); // the indigo is now a ring around the beni
  assert.equal(inkAt(ops, [0.5 + 0.2, 0.5]), -1);
});

test("seed is deterministic, within budget, and fully grown", () => {
  const a = seed(2.4), b = seed(2.4);
  assert.deepEqual(a, b);
  assert.ok(a.length > 20 && a.length <= NOPS);
  const A = new Float32Array(NOPS * 4), B = new Float32Array(NOPS * 4);
  const n = pack({ ops: a, queue: [] }, 0, A, B);
  assert.equal(n, a.length);
  assert.ok(near(A[2], (a[0] as { r: number }).r, 1e-6)); // full size: no growth left
  assert.ok(a.some((o) => o.t === 0 && o.ink === INK.gold));
});

test("step: queued ops are admitted, faded drops and leading strokes retired, and it settles", () => {
  const b: Bath = { ops: [], queue: [] };
  add(b, comb(0.5, 0.5, 1, 0, 0.05, 0.03, 0.4), 0);
  add(b, drop(0.5, 0.5, 0.06, INK.sumi, 0.8, 900), 0);
  assert.equal(step(b, 0, 1 / 60), true);
  assert.equal(b.ops.length, 2);
  step(b, 16, 1 / 60); // the comb is at the front now, moving only clean water: retired
  assert.equal(b.ops[0].t, 0);
  let now = 16;
  while (step(b, now, 1 / 60) && now < 5000) now += 16;
  assert.ok(now < 2000, String(now));
  // a full bath fades its oldest drop away to make room
  const f = makeBath(2);
  for (let i = 0; i < 12; i++) add(f, drop(1, 0.5, 0.05, INK.sumi, 0.8), 0);
  now = 0;
  while (f.queue.length && now < 60000) { step(f, now, 0.05); now += 50; }
  assert.equal(f.queue.length, 0);
  assert.ok(f.ops.length <= NOPS);
  // instant (calm) adds land at once and trim the oldest
  const c = makeBath(2), before = c.ops.length;
  add(c, drop(1, 0.5, 0.05, INK.gold, 0.8), 0, true);
  assert.equal(c.ops.length, Math.min(NOPS, before + 1));
  assert.equal(c.queue.length, 0);
});

test("crackle tile and seams are deterministic SVG path data", () => {
  const p = cracklePath();
  assert.equal(p, cracklePath());
  assert.match(p, /^M[\d. -]+(L[\d. -]+)+/);
  assert.ok((p.match(/M/g) ?? []).length >= 75); // 25 cells x 3 edges, plus wrapped copies
  assert.match(crackleUrl(), /^url\("data:image\/svg\+xml,/);
  const [m, br] = seamPath(2);
  assert.deepEqual(seamPath(2), [m, br]);
  assert.notDeepEqual(seamPath(3), seamPath(2));
  assert.match(m, /^M0 /);
  assert.match(m, /L1000 [\d.]+$/);
});

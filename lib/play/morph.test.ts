import test from "node:test";
import assert from "node:assert/strict";
import { FORM_NAMES, STROKES, burst, makeSim, prng, project, sampleMask, sampleStrokes, settleSim, stepSim, target, type Form } from "./morph.ts";

/** A filled square in the middle of an S*S mask. */
function square(S: number): Uint8Array {
  const m = new Uint8Array(S * S);
  for (let y = S / 4; y < (3 * S) / 4; y++) for (let x = S / 4; x < (3 * S) / 4; x++) m[y * S + x] = 1;
  return m;
}

test("mask samples fill -1..1 as a thin solid, bottom to top", () => {
  const f = sampleMask(square(40), 40, 500, prng(1));
  for (let i = 0; i < 500; i++) {
    const x = f.pts[i * 3], y = f.pts[i * 3 + 1], z = f.pts[i * 3 + 2];
    assert.ok(Math.abs(x) <= 1.001 && Math.abs(y) <= 1.001 && Math.abs(z) <= 0.161);
    assert.ok(f.rise[i] >= -0.001 && f.rise[i] <= 1.001);
  }
});

test("projection: no rotation keeps x, y; nearer points grow", () => {
  const [x, y, k] = project(0.5, -0.25, 0, 0, 0, 4);
  assert.ok(Math.abs(x - 0.5) < 1e-9 && Math.abs(y + 0.25) < 1e-9 && k === 1);
  assert.ok(project(0, 0, -1, 0, 0, 4)[2] > 1);
});

test("the sim streams into form, holds it, and rebuilds after a burst", () => {
  const forms: Form[] = [0, 1].map((k) => sampleMask(square(32 + k * 8), 32 + k * 8, 300, prng(k + 2)));
  const s = makeSim(320, forms, prng(5));
  let moving = 1;
  for (let i = 0; i < 60 * 8 && moving; i++) moving = stepSim(s, 1 / 60);
  assert.equal(moving, 0);
  const tg = [0, 0, 0];
  target(s, 10, tg);
  assert.ok(Math.hypot(s.P[30] - tg[0], s.P[31] - tg[1], s.P[32] - tg[2]) < 0.1);
  burst(s, 1);
  assert.equal(s.cur, 1);
  assert.ok(stepSim(s, 1 / 60) > 0);
  settleSim(s);
  assert.equal(stepSim(s, 1 / 60), 0);
});

test("stroke samples are spread along every form", () => {
  assert.equal(STROKES.length, FORM_NAMES.length);
  for (const f of STROKES) {
    const pts = sampleStrokes(f, 60);
    assert.equal(pts.length, 60);
    for (const [x, y] of pts) assert.ok(Math.abs(x) <= 0.91 && Math.abs(y) <= 0.86);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { bend, lean, psi, restPose, spin, swirlFor, vortex, wind } from "./flow.ts";

test("the wind is divergence-free, so letters never bunch up", () => {
  const h = 0.01;
  for (const [x, y, t] of [[0, 0, 0], [1.3, 0.4, 2], [5, 1.1, 9.5], [-2, 0.2, 31]]) {
    const div = (wind(x + h, y, t)[0] - wind(x - h, y, t)[0]) / (2 * h) + (wind(x, y + h, t)[1] - wind(x, y - h, t)[1]) / (2 * h);
    assert.ok(Math.abs(div) < 5e-2, `divergence ${div} at ${x},${y},${t}`);
  }
});

test("the wind stays gentle and changes with time", () => {
  let max = 0;
  for (let x = 0; x < 9; x += 0.37) for (let t = 0; t < 20; t += 1.3) max = Math.max(max, Math.hypot(...wind(x, 0.5, t)));
  assert.ok(max < 3.2, `peak wind ${max}`);
  assert.notEqual(psi(1, 1, 0), psi(1, 1, 3));
  assert.ok(Number.isFinite(spin(2, 0.5, 4)));
});

test("the vortex turns points about the pointer, fades with distance and keeps their distance", () => {
  const [ox, oy, a] = vortex(0.5, 0, 1);
  assert.ok(a > 0.8 && a < 1);
  assert.ok(Math.abs(Math.hypot(0.5 + ox, oy) - 0.5) < 1e-9); // a pure rotation
  const far = vortex(6, 0, 1);
  assert.ok(Math.hypot(far[0], far[1]) < 1e-6 && far[2] < 1e-6);
  assert.deepEqual(vortex(0.5, 0.2, 0), [0, 0, 0]);
});

test("the swirl follows the pointer's direction and rests as a small eddy", () => {
  assert.ok(swirlFor(1, 1, 0) > 0);
  assert.ok(swirlFor(-1, 1, 0.5) < 0);
  assert.equal(swirlFor(2, 9, 0), 0.9);
  assert.equal(swirlFor(0, 0, -1), -0.22);
  assert.equal(swirlFor(0, 0, 0), 0.22);
});

test("with no wind a letter holds exactly its rest pose", () => {
  for (const i of [0, 3, 11]) {
    const r = restPose(i);
    assert.deepEqual(bend(i, i * 0.6, 0, 5, 0, { x: 1, y: 0, swirl: 1 }), { x: 0, y: r.y, rot: r.rot, skew: 0 });
    assert.ok(Math.abs(r.rot) <= 2.2 && Math.abs(r.y) <= 0.022);
  }
});

test("the bend grows with the wind and stays readable", () => {
  for (let i = 0; i < 20; i++) for (const t of [0, 3.3, 12]) {
    const half = bend(i, i * 0.55, (i % 2) * 0.9, t, 0.5, null), full = bend(i, i * 0.55, (i % 2) * 0.9, t, 1, null);
    assert.ok(Math.abs(full.x) < 0.3 && Math.abs(full.y) < 0.3, "offset under a third of an em");
    assert.ok(Math.abs(full.rot) < 28 && Math.abs(full.skew) < 24);
    assert.ok(Math.abs(full.x - 2 * half.x) < 1e-9);
  }
  const near = bend(0, 0.4, 0, 0, 1, { x: 0, y: 0, swirl: 1 }), calm = bend(0, 0.4, 0, 0, 1, null);
  assert.ok(Math.abs(near.rot - calm.rot) > 30); // the vortex visibly turns a letter beside the pointer
});

test("the extrusion leans away from the pointer", () => {
  assert.deepEqual(lean(0.7, -0.4, 0), [0.055, 0.085]);
  const [x, y] = lean(1, 1, 1);
  assert.ok(x < 0.055 && y < 0.085 && x > 0 && y > 0);
  assert.ok(lean(-1, 0, 1)[0] > 0.055);
});

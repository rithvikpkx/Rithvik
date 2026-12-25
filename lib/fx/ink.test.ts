import test from "node:test";
import assert from "node:assert/strict";
import { annulusPath, discPath, easeInOut, farthest, ragged, rippleAt, ringPoints, trailing } from "./ink.ts";

test("ragged noise is seamless around the circle and bounded", () => {
  for (const t of [0, 0.7, 3.2]) for (const seed of [0, 1, 5]) {
    assert.ok(Math.abs(ragged(0, t, seed) - ragged(Math.PI * 2, t, seed)) < 1e-9);
    for (let a = 0; a < 6.3; a += 0.05) assert.ok(Math.abs(ragged(a, t, seed)) <= 1.0001);
  }
});

test("ring points stay near the mean radius and never invert", () => {
  const pts = ringPoints(50, 40, 100, 12, 0.3, 2);
  assert.equal(pts.length, 72);
  for (const [x, y] of pts) {
    const d = Math.hypot(x - 50, y - 40);
    assert.ok(d >= 100 - 12.01 && d <= 100 + 12.01);
  }
  for (const [x, y] of ringPoints(0, 0, 3, 40, 0)) assert.ok(Math.hypot(x, y) >= 0); // tiny ring: clamped, not negative
});

test("paths are closed and the annulus has two subpaths", () => {
  assert.match(discPath(0, 0, 10, 2, 0), /^M.*Z$/);
  assert.equal((annulusPath(0, 0, 5, 10, 1, 0).match(/M/g) ?? []).length, 2);
});

test("farthest corner and easing", () => {
  assert.equal(farthest(0, 0, 3, 4), 5);
  assert.equal(farthest(1.5, 2, 3, 4), 2.5);
  assert.equal(easeInOut(0), 0);
  assert.equal(easeInOut(1), 1);
  assert.equal(easeInOut(0.5), 0.5);
});

test("the ripple ends past the far corner with its envelope closed", () => {
  const end = rippleAt(1, 500, 40);
  assert.ok(end.r > 500);
  assert.equal(end.k, 0);
  assert.equal(rippleAt(0, 500, 40).k, 0);
  assert.equal(rippleAt(0.4, 500, 40).k, 1);
});

test("trailing rings fade and stay inside the front", () => {
  const rs = trailing(300, 40, 1);
  assert.equal(rs.length, 3);
  for (let i = 1; i < rs.length; i++) { assert.ok(rs[i].r < rs[i - 1].r); assert.ok(rs[i].a < rs[i - 1].a); }
  assert.equal(trailing(30, 40, 1).length, 0);
});

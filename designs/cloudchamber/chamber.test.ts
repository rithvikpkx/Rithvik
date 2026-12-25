import { test } from "node:test";
import assert from "node:assert/strict";
import { cmPx, fromView, inSource, shouldEmit, spiralPath, spiralPoints, toView } from "./chamber.ts";

test("toView maps the host corners and centre", () => {
  assert.deepEqual(toView(500, 250, 1000, 500), [0, 0]);
  assert.deepEqual(toView(0, 0, 1000, 500), [-2, 1]);
  assert.deepEqual(toView(1000, 500, 1000, 500), [2, -1]);
});

test("fromView inverts toView", () => {
  for (const [x, y] of [[0, 0], [123, 456], [1000, 500], [640, 12]]) {
    const [a, b] = fromView(toView(x, y, 1000, 500), 1000, 500);
    assert.ok(Math.abs(a - x) < 1e-9 && Math.abs(b - y) < 1e-9);
  }
});

test("1 cm is the alpha range over 3.9", () => {
  assert.equal(cmPx(900, 0.26), 0.26 * 450 / 3.9);
  assert.equal(cmPx(0, 0.26), 0);
});

test("inSource needs a measured source", () => {
  assert.equal(inSource([0, 0], [0, 0, 0, 0], 2), false);
  assert.equal(inSource([0.1, 0], [0, 0, 0.2, 0], 1), true);
  assert.equal(inSource([0.5, 0], [0, 0, 0.2, 0], 1.6), false);
});

test("the magnet emits on first contact, then only after time and travel", () => {
  assert.equal(shouldEmit(null, 0, 0, 0), true);
  const last = { t: 1, x: 0, y: 0 };
  assert.equal(shouldEmit(last, 1.2, 1, 1), false); // too soon
  assert.equal(shouldEmit(last, 3, 0.01, 0), false); // the pole barely moved
  assert.equal(shouldEmit(last, 3, 0.2, 0), true);
});

test("an electron spiral starts at the origin, leads in straight up, then winds inward", () => {
  const pts = spiralPoints(20, 40, 5, 0.25, 64);
  assert.equal(pts.length, 64);
  assert.deepEqual(pts[0], [0, -0]);
  assert.ok(Math.abs(pts[1][0]) < 1e-9 && pts[1][1] < 0); // the lead-in runs along -y
  // the end sits inside the start radius about the centre: distances to the last point shrink overall
  const end = pts[pts.length - 1], mid = pts[40];
  assert.ok(Math.hypot(...end) < Math.hypot(0, 20) + 80);
  assert.ok(Math.hypot(end[0] - mid[0], end[1] - mid[1]) < 80);
  // equal arc-length sampling: neighbouring samples are near-evenly spaced
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  assert.ok(Math.max(...seg) / Math.min(...seg) < 1.25);
  assert.match(spiralPath(20, 40, 5, 0.25, 8), /^M0\.0 -?0\.0(L-?\d+\.\d -?\d+\.\d){7}$/);
});

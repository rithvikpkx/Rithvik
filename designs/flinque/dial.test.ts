import { test } from "node:test";
import assert from "node:assert/strict";
import { CAMS, SUB, dialOf, lampAngle, lampVars, reserve, restLamp, roman, roseAt, secondsTurn, ticks, union } from "./dial.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("a re-cut flattens the wave, swaps the cam unseen, then raises the new one", () => {
  const [a, b] = [CAMS[0], CAMS[1]];
  assert.deepEqual(roseAt(a, b, 0, 1000).slice(0, 2), [a[0], a[1]]); // the old cam at full depth
  assert.deepEqual(roseAt(a, b, 1, 1000).slice(0, 2), [b[0], b[1]]); // the new cam at full depth
  near(roseAt(a, b, 0.5, 1000)[1], 0); // nothing shows at the swap
  assert.equal(roseAt(a, b, 0.49, 1000)[0], a[0]);
  assert.equal(roseAt(a, b, 0.51, 1000)[0], b[0]);
  assert.ok(roseAt(a, b, 0.25, 1000)[1] < a[1] && roseAt(a, b, 0.75, 1000)[1] < b[1]);
  assert.deepEqual(roseAt(a, b, 7, 1000), roseAt(a, b, 1, 1000)); // clamped
});

test("twist is per pixel: it scales with the hero's width and never blows up on a tiny one", () => {
  const cam = CAMS[1];
  near(roseAt(cam, cam, 1, 1400)[2], (cam[2] * 4.2) / 1400);
  near(roseAt(cam, cam, 1, 20)[2], (cam[2] * 4.2) / 200);
});

test("the reserve hugs the text, in the host's own pixels", () => {
  const host = { left: 10, top: 100, right: 1010, bottom: 900 };
  const u = union([{ left: 110, top: 300, right: 510, bottom: 400 }, { left: 0, top: 0, right: 0, bottom: 0 }, { left: 110, top: 420, right: 410, bottom: 500 }]);
  assert.deepEqual(u, { left: 110, top: 300, right: 510, bottom: 500 });
  assert.deepEqual(reserve(u, host, 20), [300, 300, 220, 120]);
  assert.equal(union([]), null);
  assert.deepEqual(reserve(null, host, 20).slice(2), [0, 0]); // no text: nothing to smoke
});

test("the dial sits on the portrait and the lamp rests up and to its left", () => {
  const host = { left: 0, top: 50, right: 1440, bottom: 950 }, fig = { left: 900, top: 250, right: 1300, bottom: 650 };
  const [cx, cy, r0] = dialOf(fig, host);
  assert.deepEqual([cx, cy], [1100, 400]);
  near(r0, 400 * SUB);
  const [lx, ly] = restLamp(cx, cy, r0);
  assert.ok(lx < cx && ly < cy);
  const a = lampAngle(lx, ly, cx, cy);
  assert.ok(a < 0 && a > -90); // between 9 and 12 o'clock
  // scrolled away, it has swung over to the right, still above the dial; the swing is clamped
  const [sx, sy] = restLamp(cx, cy, r0, 1);
  assert.ok(sx > cx && sy < cy);
  assert.deepEqual(restLamp(cx, cy, r0, 5), [sx, sy]);
  assert.deepEqual(restLamp(cx, cy, r0, -1), [lx, ly]);
});

test("lamp bearings read clockwise from 12 and the CSS lamp stays inside -1..1", () => {
  near(lampAngle(0, -10, 0, 0), 0);
  near(lampAngle(10, 0, 0, 0), 90);
  near(Math.abs(lampAngle(0, 10, 0, 0)), 180);
  near(lampAngle(-10, 0, 0, 0), -90);
  assert.deepEqual(lampVars(500, 250, 1000, 500), [0, 0]);
  assert.deepEqual(lampVars(-400, 9000, 1000, 500), [-1, 1]);
});

test("the seconds track prints sixty ticks, every fifth a long one", () => {
  const t = ticks();
  assert.equal(t.length, 60);
  assert.equal(t.filter((k) => k.major).length, 12);
  assert.deepEqual([t[0].x1, t[0].x2], [0, 0]); // 12 o'clock is straight up
  assert.ok(t[0].y1 < 0 && t[0].y2 < t[0].y1);
  assert.ok(Math.hypot(t[0].x1, t[0].y1) < Math.hypot(t[1].x1, t[1].y1)); // a major tick reaches further in
  near(Math.hypot(t[15].x2, t[15].y2), 53, 0.01);
});

test("the marker steps six degrees a second and never turns back", () => {
  assert.equal(secondsTurn(120_000, 120), 0);
  assert.equal(secondsTurn(121_999, 120), 6);
  assert.equal(secondsTurn(185_000, 120), 390);
});

test("applied numerals", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 12].map(roman), ["I", "II", "III", "IV", "V", "VI", "IX", "XII"]);
  assert.equal(roman(0), "");
});

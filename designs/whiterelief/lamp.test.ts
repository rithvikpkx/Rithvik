import { test } from "node:test";
import assert from "node:assert/strict";
import { easeLamp, introLamp, keepBox, lightDir, panel, reliefDepth, restLamp, type Vec3 } from "./lamp.ts";

test("the lamp rests high on the right and starts its sweep low past the right edge", () => {
  const r = restLamp(1440, 900), i = introLamp(1440, 900);
  assert.ok(r[0] > 1440 * 0.8 && r[1] < 900 * 0.2);
  assert.ok(i[0] > 1440 && i[1] > r[1] && i[2] < r[2]);
});

test("the relief depth is clamped for phones and big screens", () => {
  assert.equal(reliefDepth(390, 700), 9.36);
  assert.equal(reliefDepth(3000, 2000), 22);
  assert.equal(reliefDepth(200, 200), 9);
});

test("the panel keeps clear of the header and sits inside the hero", () => {
  const [l, t, r, b] = panel(1440, 900, 64);
  assert.ok(l > 0 && t > 64 && r < 1440 && b < 900 && r > l && b > t);
});

test("a keep box is relative to the hero and padded", () => {
  assert.deepEqual(keepBox({ left: 110, top: 220, width: 200, height: 100 }, { left: 10, top: 20, width: 1000, height: 800 }, 8), [200, 250, 108, 58]);
});

test("easing the lamp converges and then reports it has arrived", () => {
  let l: Vec3 = [0, 0, 100];
  const t: Vec3 = [100, 50, 200];
  let moving = true, n = 0;
  while (moving && n < 1000) { [l, moving] = easeLamp(l, t, 1 / 60, 7); n++; }
  assert.ok(n < 200, `took ${n} frames`);
  assert.deepEqual(l, t);
});

test("the light direction points from the letter toward the lamp", () => {
  const [x, y] = lightDir(0, 0, [3, -4, 10]);
  assert.ok(Math.abs(x - 0.6) < 1e-9 && Math.abs(y + 0.8) < 1e-9);
  assert.deepEqual(lightDir(5, 5, [5, 5, 10]), [0, -1]);
});

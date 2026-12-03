import test from "node:test";
import assert from "node:assert/strict";
import { deform, hopFrom, letter, nearest, pull, release, rubber, settled, shown, step, touchIntent, weight } from "./elastic.ts";

const word = () => [0, 1, 2, 3, 4].map((i) => letter(100 + i * 40, 50));

test("a drag pulls the grabbed letter most and stays bounded", () => {
  const ls = word();
  pull(ls, 300, 0, 180, 60);
  assert.ok(ls[2].tx > ls[0].tx && ls[2].tx > ls[4].tx);
  assert.ok(ls[2].tx <= 90 + 1e-9); // lim = max(48, 1.5 * fs)
  assert.equal(weight(ls, ls[2], 180, 60), 1);
});

test("rubber never passes its limit and keeps direction", () => {
  const [x, y] = rubber(3000, 4000, 100);
  assert.ok(Math.hypot(x, y) <= 100);
  assert.ok(Math.abs(x / y - 0.75) < 1e-9);
});

test("released letters spring home and settle with overshoot", () => {
  const ls = word();
  pull(ls, 120, -40, 180, 60);
  for (let i = 0; i < 60; i++) step(ls, 1 / 60, 0, 0);
  release(ls);
  let crossed = false;
  for (let i = 0; i < 600 && !settled(ls); i++) { step(ls, 1 / 60, 0, 0); if (ls[2].x < 0) crossed = true; }
  assert.ok(settled(ls));
  assert.ok(crossed, "the snap overshoots");
});

test("a hop ripples outward from the tapped letter and settles", () => {
  const ls = word();
  hopFrom(ls, 2, 1000);
  assert.ok(ls[2].kick < ls[0].kick);
  let t = 1000;
  for (let i = 0; i < 400 && !settled(ls); i++) { t += 16; step(ls, 0.016, t, 200); }
  assert.ok(settled(ls));
  assert.equal(nearest(ls, 181), 2);
});

test("a letter at rest is undeformed; a stretched one thins", () => {
  const ls = word();
  assert.deepEqual(deform(ls, 2).m.map((v) => +v.toFixed(6)), [1, 0, 0, 1]);
  ls[3].x = 40; // letter 3 runs ahead, so the span letter 2 sits in (letters 1 to 3) stretches
  const d = deform(ls, 2);
  assert.ok(d.m[0] > 1 && d.m[3] < 1 && d.strain > 0);
});

test("text-transform and touch intent", () => {
  assert.equal(shown("a", "uppercase", false), "A");
  assert.equal(shown("a", "capitalize", false), "a");
  assert.equal(shown("a", "capitalize", true), "A");
  assert.equal(touchIntent(4, 3), "");
  assert.equal(touchIntent(2, 14), "scroll");
  assert.equal(touchIntent(16, 4), "drag");
  assert.equal(touchIntent(12, 11), "");
});

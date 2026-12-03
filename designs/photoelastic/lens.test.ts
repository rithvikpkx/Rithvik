import { test } from "node:test";
import assert from "node:assert/strict";
import { approach, bend, comb, coverage, pitch, progress } from "./lens.ts";

test("pitch stays between 9 and 18 px", () => {
  assert.equal(pitch(300), 9);
  assert.equal(pitch(1400), 18);
  assert.equal(pitch(1050), 15);
});

test("progress runs from the bottom of the view to a quarter from its top", () => {
  assert.equal(progress(900, 900), 0);
  assert.equal(progress(1200, 900), 0);
  assert.equal(progress(225, 900), 1);
  assert.ok(Math.abs(progress(562.5, 900) - 0.5) < 1e-9);
});

test("at rest every slat is full, whatever the progress", () => {
  for (const p of [0, 0.3, 0.7, 1]) for (const x of [0, 0.5, 1]) assert.equal(coverage(p, x, 0), 1);
  assert.equal(comb(1200, 800, 16, 0.4, 0), null, "no clip at rest: the section is fully readable");
  assert.equal(comb(1200, 800, 16, 1, 1), null, "no clip once arrived");
});

test("moving, the slats open in a sweep from the left", () => {
  assert.equal(coverage(0, 0, 1), 0);
  const l = coverage(0.4, 0.1, 1), r = coverage(0.4, 0.9, 1);
  assert.ok(l > r, "the left side opens first");
  assert.ok(coverage(0.4, 0.5, 0.5) > coverage(0.4, 0.5, 1), "a gentler motion keeps more of each slat");
});

test("the comb is one rect per open lens, inside the box horizontally", () => {
  const pts = comb(160, 100, 16, 0.5, 1, 10)!;
  const xy = pts.split(",").map((s) => s.trim().split(" ").map(parseFloat));
  assert.equal(xy.length % 4, 0);
  assert.ok(xy.every(([x, y]) => x >= 0 && x <= 160 && (y === -10 || y === 110)));
  assert.equal(comb(160, 100, 16, 0, 1), "0px 0px,0px 0px,0px 0px", "nothing open yet: nothing shown");
});

test("the strength rises fast, falls slower, and lands exactly", () => {
  const up = approach(0, 1, 0.05), down = 1 - approach(1, 0, 0.05);
  assert.ok(up > down);
  let e = 1;
  for (let i = 0; i < 200; i++) e = approach(e, 0, 1 / 60);
  assert.equal(e, 0);
});

test("the lean is zero at either end and at rest", () => {
  assert.equal(bend(0, 1), 0);
  assert.ok(bend(1, 1) < 1e-9);
  assert.equal(bend(0.5, 0), 0);
  assert.ok(Math.abs(bend(0.5, 1) - 1) < 1e-9);
});

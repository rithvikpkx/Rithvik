import { test } from "node:test";
import assert from "node:assert/strict";
import { bands, colorsOf, formOf, pathD, points, ribbon } from "./voice-form.ts";
import { VOICES } from "./voice.ts";

test("every voice has its own stable form", () => {
  const keys = VOICES.map((v) => JSON.stringify(formOf(v.id)));
  assert.equal(new Set(keys).size, VOICES.length);
  assert.deepEqual(formOf("marin"), formOf("marin"));
});

test("outlines are finite, normalised and closed", () => {
  for (const v of VOICES) {
    const p = points(formOf(v.id), 96);
    const r = p.map(([x, y]) => Math.hypot(x, y));
    assert.ok(r.every(Number.isFinite), v.id);
    assert.ok(Math.abs(Math.max(...r) - 1) < 1e-9, `${v.id} max radius`);
    assert.ok(Math.min(...r) > 0.45, `${v.id} too pinched`);
    const d = pathD(p, 50, 40);
    assert.match(d, /^M[\d.-]+ [\d.-]+C.*Z$/);
    assert.ok(!d.includes("NaN"), v.id);
  }
});

test("mod and spin reshape without breaking the path", () => {
  const f = formOf("jessica");
  const a = pathD(points(f, 48), 20, 16), b = pathD(points(f, 48, (th) => 1 + 0.2 * Math.sin(3 * th), 1), 20, 16);
  assert.notEqual(a, b);
  assert.ok(!b.includes("NaN"));
});

test("colours are OKLCH pairs", () => {
  for (const c of colorsOf(formOf("george"))) assert.match(c, /^oklch\(0\.\d+ 0\.\d+ \d+\)$/);
});

test("ribbon spans the width, clamps values and closes on the midline", () => {
  const d = ribbon([0, 0.5, 2, -1], -1, 100, 40, 30);
  assert.match(d, /^M0 40L0 39/);
  assert.ok(d.endsWith("L100 40Z"));
  assert.ok(d.includes(" 9")); // 2 clamps to 1: 40 - (1 + 30)
});

test("bands cut the noise floor and stay in 0..1", () => {
  assert.deepEqual(bands(new Uint8Array(128).fill(60), 8), new Array(8).fill(0));
  const loud = bands(new Uint8Array(128).fill(250), 8);
  assert.ok(loud.every((v) => v > 0.9 && v <= 1));
  assert.deepEqual(bands([], 4), [0, 0, 0, 0]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { MODES, START, field, hz, nodalDots, readout, tune } from "./modes.ts";

test("modes are distinct, n < m, and the start is one of them", () => {
  assert.equal(new Set(MODES.map((k) => k.join())).size, MODES.length);
  for (const [n, m, s] of MODES) { assert.ok(n >= 1 && n < m); assert.ok(s === 1 || s === -1); }
  assert.ok(START >= 0 && START < MODES.length);
});

test("pitch follows n² + m² and reads with a thousands comma", () => {
  assert.equal(hz([1, 2, 1]), 147);
  assert.equal(hz([3, 5, 1]), 1000);
  assert.equal(readout([3, 5, 1]), "(3,5) · 1,000 Hz");
  assert.equal(readout([1, 2, 1]), "(1,2) · 147 Hz");
  assert.equal(readout([4, 7, -1]), "(4,7) · 1,911 Hz");
});

test("the field is bounded by 2 and antisymmetric modes vanish on the diagonal", () => {
  for (const k of MODES) for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) assert.ok(Math.abs(field(k, i / 10, j / 10)) <= 2 + 1e-9);
  for (let i = 0; i <= 10; i++) assert.ok(Math.abs(field([1, 3, -1], i / 10, i / 10)) < 1e-12);
  assert.equal(field([1, 2, 1], 0, 0), 2);
});

test("the dial holds its stop inside the hysteresis band and jumps outside it", () => {
  const n = MODES.length;
  assert.equal(tune(4, 4.5 / n, n), 4); // mid-stop
  assert.equal(tune(4, 5.2 / n, n), 4); // a little past the edge: held
  assert.equal(tune(4, 5.3 / n, n), 5); // a quarter-stop past: the next one
  assert.equal(tune(4, 3.8 / n, n), 4);
  assert.equal(tune(4, 3.7 / n, n), 3);
  assert.equal(tune(4, -3, n), 0);
  assert.equal(tune(4, 9, n), n - 1);
});

test("a figure's grains lie in the box and on the nodal lines", () => {
  for (const k of MODES) {
    const d = nodalDots(k, 18, 100);
    const dots = [...d.matchAll(/M([\d.-]+) ([\d.-]+)h0/g)].map((m) => [Number(m[1]), Number(m[2])]);
    assert.ok(dots.length > 20, `${k}: ${dots.length} grains`);
    assert.equal(d.replace(/M[\d.-]+ [\d.-]+h0/g, ""), "", "nothing but dots");
    for (const [x, y] of dots) {
      assert.ok(x > -2 && x < 102 && y > -2 && y < 102);
      // |f| is at most ~|∇f| x distance: within a third of a cell of a line, f stays small next to its range of 2
      assert.ok(Math.abs(field(k, x / 100, y / 100)) < 0.75, `${k} at ${x},${y}`);
    }
  }
  assert.equal(nodalDots(MODES[0]), nodalDots(MODES[0]), "deterministic");
});

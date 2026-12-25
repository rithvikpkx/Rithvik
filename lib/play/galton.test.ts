import test from "node:test";
import assert from "node:assert/strict";
import { BALLS, CAP_ROWS, ROWS, binom, curve, drop, hop, layout, miniRuns, moments, prng, prob, seat, slot } from "./galton.ts";

test("lean moves the bounce odds, clamped", () => {
  assert.equal(prob(0), 0.5);
  assert.ok(prob(1) > 0.5 && prob(1) < 1);
  assert.equal(prob(5), prob(1));
  assert.ok(prob(-1) < 0.5 && prob(-1) > 0);
});

test("binomial bins sum to one and match the moments", () => {
  for (const p of [0.22, 0.5, 0.78]) {
    let s = 0, m = 0;
    for (let k = 0; k <= ROWS; k++) { s += binom(k, p); m += k * binom(k, p); }
    assert.ok(Math.abs(s - 1) < 1e-12);
    assert.ok(Math.abs(m - moments(p).mu) < 1e-9);
  }
});

test("the drawn curve holds about every ball", () => {
  let s = 0;
  for (let u = -0.5; u <= ROWS + 0.5; u += 0.01) s += curve(u, 0.6, BALLS) * 0.01;
  assert.ok(Math.abs(s - BALLS) < 3);
});

test("simulated drops land where the binomial says", () => {
  const r = prng(7);
  for (const lean of [-1, 0, 1]) {
    const p = prob(lean);
    let sum = 0;
    for (let i = 0; i < 4000; i++) sum += drop(p, r);
    assert.ok(Math.abs(sum / 4000 - moments(p).mu) < 0.12);
  }
});

test("the board fits its box and bins stack upward inside it", () => {
  const b = layout(600, 500);
  assert.ok(b.bx >= 0 && b.bx + b.bw <= 600 && b.by >= 0 && b.by + b.bh <= 500);
  assert.ok(b.floorY < b.by + b.bh);
  const [, y0] = slot(b, 5, 0), [, y3] = slot(b, 5, 3);
  assert.ok(y3 < y0);
  const [, yTop] = slot(b, 5, CAP_ROWS * 3 - 1);
  assert.ok(yTop > b.yBin - b.d);
  const [x0] = seat(b, 0, 0);
  assert.equal(x0, b.cx);
  assert.deepEqual(hop(0, 1, 2, 3, 4, 5), [1, 2]);
  const end = hop(1, 1, 2, 3, 4, 5);
  assert.ok(Math.abs(end[0] - 3) < 1e-9 && Math.abs(end[1] - 4) < 1e-9);
});

test("miniature runs are repeatable, one step per row, never jumping two pegs", () => {
  const a = miniRuns(7, 6, 3), b = miniRuns(7, 6, 3);
  assert.deepEqual(a, b);
  for (const p of a) {
    assert.equal(p.length, 6);
    let prev = 0;
    for (const j of p) { assert.ok(j - prev === 0 || j - prev === 1); prev = j; }
  }
});

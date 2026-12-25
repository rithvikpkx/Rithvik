import { test } from "node:test";
import assert from "node:assert/strict";
import { STAGES, sweepMask } from "./dotmatrix.ts";

/** Decodes the mask back into its SVG text. */
const svgOf = (m: string) => decodeURIComponent(m.slice('url("data:image/svg+xml,'.length, -2));

test("every stage leaves a gap between dots and gets finer", () => {
  let prev = Infinity;
  for (const s of STAGES) {
    assert.ok(s.pitch < prev); prev = s.pitch;
    for (const r of s.r) { assert.ok(r >= 1); assert.ok(2 + 2 * r <= s.pitch, `${s.pitch}: ${r}`); }
  }
});

test("the sweep mask is a deterministic, CSS-safe SVG", () => {
  const m = sweepMask(12);
  assert.equal(m, sweepMask(12));
  assert.ok(m.startsWith('url("data:image/svg+xml,'));
  assert.ok(!/["\s]/.test(m.slice(5, -2)), "no raw quotes or spaces inside the url");
  assert.ok(svgOf(m).includes("viewBox='0 0 36 36'"));
});

test("the mask is opaque at the bottom-left, clear at the top-right, about half covered", () => {
  const K = 36, rows: boolean[][] = Array.from({ length: K }, () => Array(K).fill(false));
  for (const [, x, y, w] of svgOf(sweepMask(12)).matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = 0; i < +w; i++) rows[+y][+x + i] = true;
  assert.equal(rows[K - 1][0], true);
  assert.equal(rows[0][K - 1], false);
  const on = rows.flat().filter(Boolean).length / (K * K);
  assert.ok(on > 0.4 && on < 0.6, String(on));
});

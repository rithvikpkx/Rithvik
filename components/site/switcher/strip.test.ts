import test from "node:test";
import assert from "node:assert/strict";
import { GAP, chipLeft, fitPitch, indexAt, pitchOf, stripeX } from "./strip.ts";

test("fitPitch: 10px when it fits, shrinks to fit a phone, never under 4px", () => {
  assert.equal(fitPitch(1200, 30), 10);
  const p = fitPitch(360, 30);
  assert.ok(p < 10 && p > 4);
  assert.ok(30 * p + GAP + 2 * 34 + 8 <= 360 + 1e-9);
  assert.equal(fitPitch(200, 80), 4);
});

test("pitchOf: the group gap is not a stripe", () => {
  assert.equal(pitchOf(310, 30, 15), 10);
  assert.equal(pitchOf(300, 30, 0), 10); // palettes only: no gap
  assert.equal(pitchOf(300, 30, 30), 10); // designs only: no gap
});

test("indexAt: every x names a look, the gap goes to the nearer side", () => {
  const n = 30, nd = 15, p = 10;
  for (let i = 0; i < n; i++) assert.equal(indexAt(stripeX(i, n, nd, p), n, nd, p), i);
  assert.equal(indexAt(-20, n, nd, p), 0);
  assert.equal(indexAt(5000, n, nd, p), n - 1);
  assert.equal(indexAt(nd * p + 2, n, nd, p), nd - 1); // left half of the gap: the last design
  assert.equal(indexAt(nd * p + GAP - 2, n, nd, p), nd); // right half: the first palette
  assert.equal(indexAt(155, 30, 0, p), 15); // no gap without two groups
});

test("chipLeft: over the stripe, hanging left on the right half, inside the capsule", () => {
  assert.equal(chipLeft(100, 300, 120, -40, 340), 78);
  assert.equal(chipLeft(250, 300, 120, -40, 340), 152);
  assert.equal(chipLeft(5, 300, 120, -40, 340), -17);
  assert.equal(chipLeft(-30, 300, 120, -40, 340), -40); // never past the left end
  assert.equal(chipLeft(330, 300, 200, -40, 340), 140); // never past the right end
  assert.equal(chipLeft(10, 300, 500, -40, 340), -40); // wider than the capsule: pinned left
});

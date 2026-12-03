import test from "node:test";
import assert from "node:assert/strict";
import { GAP, STEP, chipLeft, fitPitch, indexAt, pitchOf, restIndex, smoothWheel, stripeX, wheelState, wheelTick } from "./strip.ts";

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

test("restIndex: the nearest pill to scrollTop, clamped", () => {
  assert.equal(restIndex(0, 30), 0);
  assert.equal(restIndex(STEP * 3 + 20, 30), 3);
  assert.equal(restIndex(STEP * 3 + 40, 30), 4);
  assert.equal(restIndex(-50, 30), 0);
  assert.equal(restIndex(STEP * 99, 30), 29);
});

test("smoothWheel: trackpads by wheelDeltaY, else by small pixel deltas", () => {
  assert.equal(smoothWheel({ deltaMode: 0, deltaY: 4, deltaX: 0, wheelDeltaY: -12 }), true);
  assert.equal(smoothWheel({ deltaMode: 0, deltaY: 100, deltaX: 0, wheelDeltaY: -120 }), false); // a Chrome mouse notch
  assert.equal(smoothWheel({ deltaMode: 0, deltaY: 6, deltaX: 0 }), true);
  assert.equal(smoothWheel({ deltaMode: 0, deltaY: 120, deltaX: 0 }), false);
  assert.equal(smoothWheel({ deltaMode: 1, deltaY: 3, deltaX: 0 }), false); // lines: a mouse
});

test("wheelTick: one step per mouse notch", () => {
  const w = wheelState();
  assert.equal(wheelTick(w, { deltaMode: 0, deltaY: 100, deltaX: 0, wheelDeltaY: -120 }, 1000, 0), 1);
  // a second notch soon after is held off, a later one steps
  assert.equal(wheelTick(w, { deltaMode: 0, deltaY: 100, deltaX: 0, wheelDeltaY: -120 }, 1100, 1000), 0);
  assert.equal(wheelTick(w, { deltaMode: 0, deltaY: -100, deltaX: 0, wheelDeltaY: 120 }, 1400, 1000), -1);
  assert.equal(wheelTick(w, { deltaMode: 1, deltaY: 3, deltaX: 0 }, 3000, 1400), 1); // Firefox lines
});

test("wheelTick: a trackpad flick steps once and coasts, a fresh push steps again", () => {
  const w = wheelState();
  let at = 0, steps = 0, t = 1000;
  const tp = (dy: number) => ({ deltaMode: 0, deltaY: dy, deltaX: 0, wheelDeltaY: -dy * 3 });
  for (const dy of [4, 10, 18, 24, 20, 16, 12, 9, 7, 5, 4, 3, 2, 2, 1, 1, 1]) { // one flick: rising, then momentum decay
    t += 16;
    if (wheelTick(w, tp(dy), t, at)) { steps++; at = t; }
  }
  assert.equal(steps, 1);
  t += 300; // still the same gesture (no 160ms pause): the push rises again
  for (const dy of [3, 9, 20, 30]) { t += 16; if (wheelTick(w, tp(dy), t, at)) { steps++; at = t; } }
  assert.equal(steps, 2);
});

test("wheelTick: sideways and empty deltas do nothing", () => {
  const w = wheelState();
  assert.equal(wheelTick(w, { deltaMode: 0, deltaY: 40, deltaX: 80 }, 1000, 0), 0);
  assert.equal(wheelTick(w, { deltaMode: 0, deltaY: 0, deltaX: 0 }, 1000, 0), 0);
});

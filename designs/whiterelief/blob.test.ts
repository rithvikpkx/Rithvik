import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_DROPS, R0, REST, SLOTS, blobAt, circles, stepBlob, stillBlob } from "./blob.ts";

test("a landed blob swells to full size and settles under a resting pointer", () => {
  const b = blobAt(30, 30);
  let moving = true, n = 0;
  while (moving && n < 2000) { moving = stepBlob(b, { x: 30, y: 30 }, 1 / 60); n++; }
  assert.ok(n < 600, `settled after ${n} frames`);
  assert.equal(b.size, 1);
  assert.equal(circles(b)[0][2], R0);
});

test("the leader follows the pointer and the tail lags behind it", () => {
  const b = blobAt(20, 50, 1);
  for (let i = 0; i < 6; i++) stepBlob(b, { x: 80, y: 50 }, 1 / 60, () => 0.5);
  assert.ok(b.lead.x > 50);
  assert.ok(b.tail[5].x < b.lead.x);
});

test("a fast stroke sheds droplets, never more than the slots hold, and they dry up", () => {
  const b = blobAt(0, 50, 1);
  for (let i = 0; i < 30; i++) stepBlob(b, { x: i % 2 ? 0 : 100, y: 50 }, 1 / 60, () => 0.5);
  assert.ok(b.drops.length > 0 && b.drops.length <= MAX_DROPS);
  for (let i = 0; i < 200; i++) stepBlob(b, { x: 50, y: 50 }, 1 / 60, () => 0.5);
  assert.equal(b.drops.length, 0);
});

test("with the pointer away the blob drifts home to rest over the face", () => {
  const b = blobAt(90, 90, 1);
  for (let i = 0; i < 600; i++) stepBlob(b, null, 1 / 60);
  assert.ok(Math.hypot(b.lead.x - REST.x, b.lead.y - REST.y) < 0.1);
});

test("there is always one circle per slot", () => {
  assert.equal(circles(blobAt(0, 0)).length, SLOTS);
  const s = circles(stillBlob());
  assert.equal(s.length, SLOTS);
  assert.ok(s.filter((c) => c[2] > 0).length === SLOTS - MAX_DROPS + 2);
});

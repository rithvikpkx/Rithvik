import { test } from "node:test";
import assert from "node:assert/strict";
import { CHARS, advance, cell, flutter, platform, pose, route, send } from "./flaps.ts";

test("route ends on the target and only moves forward through the drum", () => {
  const r = route(" ", "R");
  assert.equal(r.at(-1), "R");
  let prev = CHARS.indexOf(" ");
  for (const ch of r) { const i = CHARS.indexOf(ch); assert.ok(i > prev, `${ch} after ${CHARS[prev]}`); prev = i; }
});

test("route is empty when already there, thins long runs, and jumps off-drum characters", () => {
  assert.deepEqual(route("A", "A"), []);
  assert.ok(route("A", "Z", 0, 8).length <= 8);
  assert.ok(route("A", "Z", 3, 8).length <= 11);
  assert.deepEqual(route("A", "é"), ["é"]);
  // wrapping round the end of the drum still lands
  assert.equal(route("9", "C").at(-1), "C");
});

test("a sent cell waits, falls through its queue and comes to rest on the target", () => {
  const c = cell(" ");
  send(c, "K", 0.2);
  assert.equal(pose(c).half, null); // still waiting
  let busy = true, n = 0;
  while (busy && n++ < 1000) busy = advance(c, 1 / 60);
  assert.equal(c.cur, "K");
  assert.equal(c.q.length, 0);
  assert.equal(pose(c).half, null);
});

test("send continues from the end of a running queue", () => {
  const c = cell("A");
  send(c, "D");
  send(c, "B");
  assert.equal(c.q.at(-1), "B");
  assert.ok(c.q.includes("D"));
});

test("pose: the top half falls first, then the bottom half lands, brighter", () => {
  const c = cell("A");
  send(c, "B");
  advance(c, c.dur * 0.25);
  const p1 = pose(c);
  assert.equal(p1.half, "t"); assert.equal(p1.f, "A"); assert.equal(p1.b, "B"); assert.ok(p1.angle < 0 && p1.light < 1);
  advance(c, c.dur * 0.5);
  const p2 = pose(c);
  assert.equal(p2.half, "b"); assert.equal(p2.f, "B"); assert.ok(p2.angle > 0 && p2.light > 1);
});

test("flutter falls two on and returns, and is ignored mid-flip", () => {
  const c = cell("M");
  assert.ok(flutter(c));
  assert.deepEqual(c.q, ["N", "O", "M"]);
  assert.equal(flutter(c), false);
  while (advance(c, 1 / 60));
  assert.equal(c.cur, "M");
});

test("platform numbers are two digits", () => {
  assert.equal(platform(1), "01");
  assert.equal(platform(12), "12");
});

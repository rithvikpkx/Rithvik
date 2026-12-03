import { test } from "node:test";
import assert from "node:assert/strict";
import { SWAP_MS, TUNE_MS, appendText, liveChange, settleMs, tuneOf } from "./voice-live.ts";
import { STYLES, paceOf } from "./voice.ts";

const base = tuneOf({ voice: "jessica", style: "upbeat", rate: 1 });

test("tuneOf allow-lists and clamps the picks", () => {
  assert.deepEqual(tuneOf({ voice: "nope", style: "shouty", rate: 9 }), { voice: "jessica", style: "upbeat", rate: 1.75, pace: paceOf(1.75) });
  assert.equal(tuneOf({ voice: "george", style: "calm", rate: "x" }).rate, 1);
});

test("same settings need nothing", () => {
  assert.deepEqual(liveChange(base, { ...base }), { t: "none" });
});

test("speed within one pace phrase needs nothing; crossing into another appends once", () => {
  assert.deepEqual(liveChange(base, tuneOf({ voice: "jessica", style: "upbeat", rate: 1.05 })), { t: "none" });
  const fast = tuneOf({ voice: "jessica", style: "upbeat", rate: 1.5 });
  const c = liveChange(base, fast);
  assert.equal(c.t, "append");
  assert.ok(c.t === "append" && c.text.includes(fast.pace));
});

test("a style sent by an old client changes nothing: there is only the upbeat style", () => {
  assert.deepEqual(liveChange(base, tuneOf({ voice: "jessica", style: "calm", rate: 1 })), { t: "none" });
  assert.ok(appendText("upbeat", base.pace).includes(STYLES.upbeat));
});

test("a voice change reconnects, even alongside a speed change", () => {
  assert.deepEqual(liveChange(base, tuneOf({ voice: "george", style: "upbeat", rate: 1.5 })), { t: "swap" });
});

test("voice changes settle longer than speed", () => {
  assert.equal(settleMs(base, tuneOf({ voice: "george", style: "upbeat", rate: 1 })), SWAP_MS);
  assert.equal(settleMs(base, tuneOf({ voice: "jessica", style: "upbeat", rate: 1.5 })), TUNE_MS);
  assert.ok(SWAP_MS > TUNE_MS);
});

test("the appended line stays well under the 500-token cap", () => {
  for (const s of Object.keys(STYLES) as (keyof typeof STYLES)[]) assert.ok(appendText(s, paceOf(1.75)).length < 600);
});

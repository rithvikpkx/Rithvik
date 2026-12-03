import { test } from "node:test";
import assert from "node:assert/strict";
import { SWAP_MS, TUNE_MS, appendText, liveChange, settleMs, tuneOf } from "./voice-live.ts";
import { STYLES, paceOf } from "./voice.ts";

const base = tuneOf({ voice: "marin", style: "natural", rate: 1 });

test("tuneOf allow-lists and clamps the picks", () => {
  assert.deepEqual(tuneOf({ voice: "nope", style: "shouty", rate: 9 }), { voice: "marin", style: "natural", rate: 1.75, pace: paceOf(1.75) });
  assert.equal(tuneOf({ voice: "cedar", style: "calm", rate: "x" }).rate, 1);
});

test("same settings need nothing", () => {
  assert.deepEqual(liveChange(base, { ...base }), { t: "none" });
});

test("speed within one pace phrase needs nothing; crossing into another appends once", () => {
  assert.deepEqual(liveChange(base, tuneOf({ voice: "marin", style: "natural", rate: 1.05 })), { t: "none" });
  const fast = tuneOf({ voice: "marin", style: "natural", rate: 1.5 });
  const c = liveChange(base, fast);
  assert.equal(c.t, "append");
  assert.ok(c.t === "append" && c.text.includes(fast.pace));
});

test("a style change appends the new style and the current pace", () => {
  const c = liveChange(base, tuneOf({ voice: "marin", style: "calm", rate: 1 }));
  assert.deepEqual(c, { t: "append", text: appendText("calm", base.pace) });
  assert.ok(c.t === "append" && c.text.includes(STYLES.calm));
});

test("a voice change reconnects, even alongside a style change", () => {
  assert.deepEqual(liveChange(base, tuneOf({ voice: "cedar", style: "upbeat", rate: 1.5 })), { t: "swap" });
});

test("voice changes settle longer than style and speed", () => {
  assert.equal(settleMs(base, tuneOf({ voice: "cedar", style: "natural", rate: 1 })), SWAP_MS);
  assert.equal(settleMs(base, tuneOf({ voice: "marin", style: "calm", rate: 1 })), TUNE_MS);
  assert.ok(SWAP_MS > TUNE_MS);
});

test("the appended line stays well under the 500-token cap", () => {
  for (const s of Object.keys(STYLES) as (keyof typeof STYLES)[]) assert.ok(appendText(s, paceOf(1.75)).length < 600);
});

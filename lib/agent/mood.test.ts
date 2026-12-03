import test from "node:test";
import assert from "node:assert/strict";
import { ATTACK_MS, LEVEL_FLOOR, LEVEL_FULL, MAX_SLEW, MOOD_HOLD_MS, MOOD_TAIL, RELEASE_MS, attackMs, firesPulse, follow, holdMood, livingFrom, moodHold, moodLabel, moodOf, shapeLevel, slew, toolWorked } from "./mood.ts";

test("moodOf: an exclamation, a superlative, a figure with a unit and a tool that worked raise excitement", () => {
  assert.equal(moodOf("He works on TinyML at Purdue.", "speaking").excite, 0);
  assert.ok(moodOf("That's amazing!", "speaking").excite >= 0.9);
  assert.ok(moodOf("It is the fastest build he has shipped", "speaking").excite >= 0.4);
  assert.ok(moodOf("it cut latency by 40%", "speaking").excite > 0);
  assert.ok(moodOf("answers in about 200 ms", "speaking").excite > 0);
  assert.ok(moodOf("a 3x speedup", "speaking").excite > 0);
  assert.equal(moodOf("he started in 2026.", "speaking").excite, 0); // a bare number is not a figure
  assert.equal(moodOf("3 experiments, 10 kids", "speaking").excite, 0); // nor is a count of things
  assert.ok(moodOf("", "ready", true).excite >= 0.4);
  assert.equal(moodOf("wow! amazing! 99%", "speaking", true).excite, 1); // capped
});

test("moodOf: thinking phrases and the thinking phase raise thinking", () => {
  assert.ok(moodOf("let me check", "speaking").think >= 0.6);
  assert.ok(moodOf("Hmm, one sec", "speaking").think >= 0.6);
  assert.ok(moodOf("Checking his resume now", "speaking").think >= 0.6);
  assert.ok(moodOf("", "thinking").think >= 0.6);
  assert.equal(moodOf("let me see, one sec", "thinking").think, 1);
  assert.equal(moodOf("Here is the project.", "speaking").think, 0);
  assert.equal(moodOf("the letter metric", "speaking").think, 0); // "let me" inside other words does not count
});

test("moodOf only reads the transcript's tail", () => {
  const old = "That's amazing! " + "and then he went on to describe the rest of it calmly. ".repeat(3);
  assert.ok(old.length > MOOD_TAIL);
  assert.equal(moodOf(old, "speaking").excite, 0);
});

test("moodLabel names the stronger side once it is clear", () => {
  assert.equal(moodLabel({ excite: 0.2, think: 0.3 }), "");
  assert.equal(moodLabel({ excite: 0.6, think: 0.1 }), "excited");
  assert.equal(moodLabel({ excite: 0.1, think: 0.6 }), "thinking");
  assert.equal(moodLabel({ excite: 0.5, think: 0.7 }), "thinking");
  assert.equal(moodLabel({ excite: 0.7, think: 0.7 }), "excited");
});

test("holdMood: a label shows only after it was wanted for the whole hold, without a break", () => {
  let h = moodHold();
  h = holdMood(h, "excited", 1000);
  assert.equal(h.label, "");
  h = holdMood(h, "excited", 1000 + MOOD_HOLD_MS - 1);
  assert.equal(h.label, "");
  h = holdMood(h, "excited", 1000 + MOOD_HOLD_MS);
  assert.equal(h.label, "excited");
  // a flicker toward another label restarts that label's clock and changes nothing shown
  h = holdMood(h, "thinking", 2000);
  h = holdMood(h, "excited", 2100);
  h = holdMood(h, "thinking", 2200);
  h = holdMood(h, "thinking", 2200 + MOOD_HOLD_MS - 1);
  assert.equal(h.label, "excited");
  h = holdMood(h, "thinking", 2200 + MOOD_HOLD_MS);
  assert.equal(h.label, "thinking");
  assert.equal(holdMood(h, "thinking", 9000), h); // nothing changed: the same object
  h = holdMood(h, "", 9000);
  assert.equal(holdMood(h, "", 9000 + MOOD_HOLD_MS).label, "");
});

test("toolWorked and firesPulse", () => {
  assert.equal(toolWorked("Done: it happened on the visitor's screen just now."), true);
  assert.equal(toolWorked("3:04 PM in Chicago"), true);
  assert.equal(toolWorked("Rejected: unknown tool or argument."), false);
  assert.equal(toolWorked(" rejected."), false);
  assert.equal(toolWorked(""), false);
  assert.equal(firesPulse("switch_design"), true);
  assert.equal(firesPulse("operate"), true);
  assert.equal(firesPulse("open_resume"), false);
});

test("follow approaches its target and settles within a second of silence", () => {
  assert.equal(follow(0.5, 0.5, 16, ATTACK_MS), 0.5);
  assert.ok(follow(0, 1, 16, ATTACK_MS) > 0 && follow(0, 1, 16, ATTACK_MS) < 0.2);
  assert.equal(follow(0.3, 1, 0, ATTACK_MS), 0.3);
  let v = 1;
  for (let t = 0; t < 1000; t += 16) v = follow(v, 0, 16, RELEASE_MS);
  assert.ok(v < 0.03, String(v));
});

test("shapeLevel and attackMs: brighter and quicker when excited, dimmer and slower while thinking", () => {
  const calm = { excite: 0, think: 0 }, up = { excite: 1, think: 0 }, hm = { excite: 0, think: 1 };
  const half = (LEVEL_FLOOR + LEVEL_FULL) / 2; // a raw level half way up the working range
  assert.ok(Math.abs(shapeLevel(half, calm) - 0.5) < 1e-9);
  assert.ok(shapeLevel(half, up) > 0.5);
  assert.ok(shapeLevel(half, hm) < 0.5);
  assert.equal(shapeLevel(LEVEL_FULL, calm), 1); // ordinary speech reaches the top
  assert.equal(shapeLevel(1, up), 1);
  assert.equal(shapeLevel(-1, calm), 0);
  assert.equal(shapeLevel(LEVEL_FLOOR, up), 0); // the noise floor is silence, whatever the mood
  assert.ok(attackMs(up) < attackMs(calm) && attackMs(calm) < attackMs(hm));
});

test("slew: no value moves faster than the flash limit allows, even after a stalled frame", () => {
  assert.equal(slew(0, 1, 16), 16 * MAX_SLEW);
  assert.equal(slew(1, 0, 16), 1 - 16 * MAX_SLEW);
  assert.equal(slew(0.5, 0.51, 16), 0.51); // a small move lands exactly
  assert.equal(slew(0.2, 0.2, 16), 0.2);
  assert.equal(slew(0, 1, -5), 0);
  assert.ok(slew(0, 1, 60_000) <= 0.25); // a hidden tab coming back does not jump
  // a full swing through 100 ms of 60 Hz frames moves at most half way: 15% effects stay under 7.5% per 100 ms
  let v = 0;
  for (let i = 0; i < 6; i++) v = slew(v, 1, 100 / 6);
  assert.ok(v <= 0.5 + 1e-9, String(v));
  assert.ok(v * 0.15 < 0.1);
});

test("livingFrom: the URL wins, then the stored choice, then the default", () => {
  assert.equal(livingFrom(null, null, false), false);
  assert.equal(livingFrom(null, "1", false), true);
  assert.equal(livingFrom("1", null, false), true);
  assert.equal(livingFrom("0", "1", false), false);
  assert.equal(livingFrom("yes", "1", false), true); // an unknown value is ignored
  assert.equal(livingFrom(null, null, true), true); // on for everyone
  assert.equal(livingFrom(null, "0", true), false); // and still switchable off
});

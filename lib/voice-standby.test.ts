import { test } from "node:test";
import assert from "node:assert/strict";
import { IDLE_S, KEEP, WAKE_VAD, keepSample, standby, standbySession, standbyStep, type Standby, type StandbyEvent, type WakeSample } from "./voice-standby.ts";

/** Replays [event, ms] pairs from a fresh state; returns the final state, the rests seen and the samples. */
function replay(events: [StandbyEvent, number][]) {
  let s: Standby = standby();
  const rests: string[] = [], samples: WakeSample[] = [];
  for (const [e, at] of events) {
    const r = standbyStep(s, e, at);
    s = r.s; rests.push(s.rest);
    if (r.sample) samples.push(r.sample);
  }
  return { s, rests, samples };
}

test("session settings: defaults, clamping and junk", () => {
  assert.equal(IDLE_S, 15); // standby after 15 quiet seconds unless VOICE_IDLE_S says otherwise
  assert.deepEqual(standbySession(), { wake_policy: { type: "speech", vad_threshold: WAKE_VAD }, idle_timeout_s: IDLE_S });
  assert.equal(standbySession("2").idle_timeout_s, 5);
  assert.equal(standbySession("600").idle_timeout_s, 60);
  assert.equal(standbySession("12.6").idle_timeout_s, 13); // whole seconds only
  assert.equal(standbySession("soon").idle_timeout_s, IDLE_S);
  assert.equal(standbySession("", "1.4").wake_policy.vad_threshold, 1);
  assert.equal(standbySession(undefined, "-1").wake_policy.vad_threshold, 0);
  assert.equal(standbySession(undefined, "loud").wake_policy.vad_threshold, WAKE_VAD);
  assert.equal(standbySession(undefined, "0.7").wake_policy.vad_threshold, 0.7);
});

test("the first wake is measured but shows no waking chip", () => {
  const { rests, samples } = replay([["resumed", 1000], ["input", 1400], ["input", 2200], ["output", 3000]]);
  assert.deepEqual(rests, ["awake", "awake", "awake", "awake"]);
  assert.deepEqual(samples, [{ ms: 2000, gapMs: 800, first: true }]);
});

test("pause, then a wake: resting -> waking -> awake, one sample from resume to the first reply", () => {
  const { rests, samples } = replay([
    ["resumed", 0], ["output", 500], ["paused", 20_000],
    ["resumed", 30_000], ["input", 30_300], ["input", 31_000], ["settled", 31_500], ["output", 33_000], ["output", 33_100],
  ]);
  assert.deepEqual(rests, ["awake", "awake", "resting", "waking", "waking", "waking", "awake", "awake", "awake"]);
  assert.deepEqual(samples, [{ ms: 500, gapMs: null, first: true }, { ms: 3000, gapMs: 2000, first: false }]);
});

test("a wake with no reply (noise) is dropped at the next pause", () => {
  const { s, samples } = replay([["resumed", 0], ["paused", 20_000], ["resumed", 25_000], ["paused", 45_000], ["resumed", 50_000], ["output", 51_000]]);
  assert.deepEqual(samples, [{ ms: 1000, gapMs: null, first: false }]);
  assert.equal(s.rest, "waking");
});

test("speech while resting counts as the wake when no resume event arrives", () => {
  const { rests, samples } = replay([["output", 0], ["paused", 20_000], ["input", 26_000], ["output", 27_500]]);
  assert.deepEqual(rests, ["awake", "resting", "waking", "waking"]);
  assert.deepEqual(samples, [{ ms: 1500, gapMs: 1500, first: false }]);
});

test("a duplicate resume while awake does not restart the clock", () => {
  const { samples } = replay([["resumed", 0], ["resumed", 900], ["output", 1000]]);
  assert.deepEqual(samples, [{ ms: 1000, gapMs: null, first: true }]);
});

test("settled only ends waking", () => {
  assert.equal(standbyStep({ ...standby(), rest: "resting" }, "settled", 0).s.rest, "resting");
});

test("keepSample keeps the newest few", () => {
  let list: WakeSample[] = [];
  for (let i = 0; i < KEEP + 3; i++) list = keepSample(list, { ms: i, gapMs: null, first: false });
  assert.equal(list.length, KEEP);
  assert.equal(list[0].ms, 3);
});

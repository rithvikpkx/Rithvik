import test from "node:test";
import assert from "node:assert/strict";
import { METER_IDLE, median, meterRead, meterStep, type MeterEvent, type MeterState } from "./session-meter.ts";

const run = (events: MeterEvent[], s: MeterState = METER_IDLE) => events.reduce(meterStep, s);

test("meter: nothing counts before a conversation starts; a start resets it", () => {
  const s = run([{ t: "tool", ms: 300 }, { t: "in", at: 5 }, { t: "out", at: 900 }]);
  assert.equal(s, METER_IDLE);
  const busy = run([{ t: "start", at: 0 }, { t: "tool", ms: 300 }]);
  assert.deepEqual(meterRead(run([{ t: "start", at: 1000 }], busy), 1000), { seconds: 0, toolCalls: 0, replyGapMs: 0, toolMsP50: 0, contextRatio: 0, backendCalls: 0 });
});

test("meter: time live from the wall clock until the session reports billed seconds", () => {
  const s = run([{ t: "start", at: 10_000 }]);
  assert.equal(meterRead(s, 202_000).seconds, 192);
  const billed = run([{ t: "usage", seconds: 150.4, ratio: 0.12 }], s);
  assert.equal(meterRead(billed, 202_000).seconds, 150);
  assert.equal(meterRead(billed, 202_000).contextRatio, 0.12);
  assert.equal(run([{ t: "usage", seconds: Number.NaN, ratio: -1 }], billed).usageSeconds, 150.4, "junk usage is ignored");
});

test("meter: a voice swap's new session counts on from what the last one billed", () => {
  const s = run([{ t: "start", at: 0 }, { t: "usage", seconds: 100 }, { t: "usage", seconds: 120 }, { t: "usage", seconds: 5 }, { t: "usage", seconds: 30 }]);
  assert.equal(meterRead(s, 0).seconds, 150);
  assert.equal(meterRead(run([{ t: "start", at: 0 }, { t: "usage", seconds: 8 }], s), 0).seconds, 8, "a new conversation starts over");
});

test("meter: the reply gap runs from the visitor's last words to RAG's first, on the session clock when it can", () => {
  const s = run([
    { t: "start", at: 0 },
    { t: "in", at: 1000, endMs: 4000 }, { t: "in", at: 1500, endMs: 4500 }, // the gap counts from the last words
    { t: "out", at: 3000, startMs: 5700 }, { t: "out", at: 3200, startMs: 5900 }, // only RAG's first words after them
    { t: "in", at: 10_000 }, { t: "out", at: 12_000 }, // no session clock: the page's
    { t: "in", at: 20_000 }, { t: "out", at: 90_000 }, // a minute-plus pause is not a reply
  ]);
  assert.deepEqual(s.gaps, [1200, 2000]);
  assert.equal(meterRead(s, 0).replyGapMs, 1600);
});

test("meter: tool calls are counted and timed; backend bursts count once", () => {
  const tools = Array.from({ length: 40 }, (_, i): MeterEvent => ({ t: "tool", ms: i < 39 ? 100 : 5000 }));
  const s = run([{ t: "start", at: 0 }, ...tools, { t: "backend", at: 100 }, { t: "backend", at: 600 }, { t: "backend", at: 1200 }, { t: "backend", at: 9000 }]);
  const m = meterRead(s, 0);
  assert.equal(m.toolCalls, 40, "counted past the samples kept for the median");
  assert.equal(m.toolMsP50, 100);
  assert.equal(m.backendCalls, 2);
});

test("median", () => {
  assert.equal(median([]), 0);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

import test from "node:test";
import assert from "node:assert/strict";
import { IDLE, seqIndex, seqStep, type SeqEvent, type SeqState } from "./sequencer.ts";

/** Runs events from `s` over `n` steps and returns the final state. */
const run = (s: SeqState, n: number, ...es: SeqEvent[]) => es.reduce((x, e) => seqStep(x, e, n), s);

test("start runs step 0's action; an empty list is done at once", () => {
  assert.deepEqual(seqStep(IDLE, { t: "start" }, 3), { k: "acting", i: 0 });
  assert.deepEqual(seqStep(IDLE, { t: "start" }, 0), { k: "done", stopped: false });
  // starting again after the end replays from the top; mid-run it is ignored
  assert.deepEqual(seqStep({ k: "done", stopped: true }, { t: "start" }, 2), { k: "acting", i: 0 });
  const mid: SeqState = { k: "speaking", i: 1 };
  assert.equal(seqStep(mid, { t: "start" }, 3), mid);
});

test("act then speak, step by step, to done", () => {
  assert.deepEqual(run(IDLE, 2, { t: "start" }, { t: "acted", i: 0 }), { k: "speaking", i: 0 });
  assert.deepEqual(run(IDLE, 2, { t: "start" }, { t: "acted", i: 0 }, { t: "spoken", i: 0 }), { k: "acting", i: 1 });
  assert.deepEqual(run(IDLE, 2, { t: "start" }, { t: "acted", i: 0 }, { t: "spoken", i: 0 }, { t: "acted", i: 1 }, { t: "spoken", i: 1 }), { k: "done", stopped: false });
});

test("dropped moves on like spoken", () => {
  assert.deepEqual(seqStep({ k: "speaking", i: 0 }, { t: "dropped", i: 0 }, 2), { k: "acting", i: 1 });
  assert.deepEqual(seqStep({ k: "speaking", i: 1 }, { t: "dropped", i: 1 }, 2), { k: "done", stopped: false });
});

test("interrupted pauses at the same step with its action done; resume re-speaks without re-acting", () => {
  const p = seqStep({ k: "speaking", i: 2 }, { t: "interrupted", i: 2 }, 5);
  assert.deepEqual(p, { k: "paused", i: 2, acted: true });
  assert.deepEqual(seqStep(p, { t: "resume" }, 5), { k: "speaking", i: 2 });
});

test("pause keeps the index; pausing mid-action resumes the action unless it finished meanwhile", () => {
  const p = seqStep({ k: "acting", i: 1 }, { t: "pause" }, 3);
  assert.deepEqual(p, { k: "paused", i: 1, acted: false });
  assert.deepEqual(seqStep(p, { t: "resume" }, 3), { k: "acting", i: 1 });
  const done = seqStep(p, { t: "acted", i: 1 }, 3);
  assert.deepEqual(done, { k: "paused", i: 1, acted: true });
  assert.deepEqual(seqStep(done, { t: "resume" }, 3), { k: "speaking", i: 1 });
  assert.deepEqual(seqStep({ k: "speaking", i: 0 }, { t: "pause" }, 3), { k: "paused", i: 0, acted: true });
  assert.equal(seqStep(done, { t: "pause" }, 3), done);
});

test("next and back run the target step's action; back stops at 0, next past the end is done", () => {
  for (const s of [{ k: "acting", i: 1 }, { k: "speaking", i: 1 }, { k: "paused", i: 1, acted: true }] as SeqState[]) {
    assert.deepEqual(seqStep(s, { t: "next" }, 3), { k: "acting", i: 2 });
    assert.deepEqual(seqStep(s, { t: "back" }, 3), { k: "acting", i: 0 });
  }
  assert.deepEqual(seqStep({ k: "speaking", i: 0 }, { t: "back" }, 3), { k: "acting", i: 0 });
  assert.deepEqual(seqStep({ k: "speaking", i: 2 }, { t: "next" }, 3), { k: "done", stopped: false });
});

test("stop ends from anywhere; done and idle ignore everything but start", () => {
  for (const s of [IDLE, { k: "acting", i: 0 }, { k: "speaking", i: 1 }, { k: "paused", i: 1, acted: false }] as SeqState[]) {
    assert.deepEqual(seqStep(s, { t: "stop" }, 3), { k: "done", stopped: true });
  }
  const d: SeqState = { k: "done", stopped: false };
  assert.equal(seqStep(d, { t: "stop" }, 3), d);
  for (const e of [{ t: "next" }, { t: "back" }, { t: "resume" }, { t: "pause" }, { t: "acted", i: 0 }] as SeqEvent[]) {
    assert.equal(seqStep(d, e, 3), d);
    assert.equal(seqStep(IDLE, e, 3), IDLE);
  }
});

test("stale completions from a skipped step are ignored", () => {
  const s: SeqState = { k: "acting", i: 2 }; // the visitor skipped ahead while step 1 was still acting
  assert.equal(seqStep(s, { t: "acted", i: 1 }, 4), s);
  const sp: SeqState = { k: "speaking", i: 2 };
  for (const e of [{ t: "spoken", i: 1 }, { t: "dropped", i: 1 }, { t: "interrupted", i: 1 }, { t: "acted", i: 2 }] as SeqEvent[]) assert.equal(seqStep(sp, e, 4), sp);
  assert.equal(seqStep({ k: "acting", i: 0 }, { t: "spoken", i: 0 }, 2).k, "acting"); // spoken before acted: not yet
  assert.equal(seqStep({ k: "acting", i: 0 }, { t: "resume" }, 2).k, "acting");
});

test("seqIndex", () => {
  assert.equal(seqIndex(IDLE), null);
  assert.equal(seqIndex({ k: "done", stopped: false }), null);
  assert.equal(seqIndex({ k: "paused", i: 3, acted: true }), 3);
});

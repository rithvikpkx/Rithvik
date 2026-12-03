import { test } from "node:test";
import assert from "node:assert/strict";
import { IDLE_MS, IDLE_TICK_MS, WARN_IDLE_MS, idleTick, type IdleVerdict } from "./voice-idle.ts";

/** Runs the clock from t=0 over [ms, busy] spans sampled every IDLE_TICK_MS; returns each verdict change as [at, verdict]. */
function run(spans: [number, boolean][]): [number, IdleVerdict][] {
  let since = 0, t = 0, last: IdleVerdict = "ok";
  const seen: [number, IdleVerdict][] = [];
  for (const [ms, busy] of spans) {
    for (const end = t + ms; t < end;) {
      t += IDLE_TICK_MS;
      const r = idleTick(since, t, busy);
      since = r.quietSince;
      if (r.verdict !== last) { last = r.verdict; seen.push([t, r.verdict]); }
    }
  }
  return seen;
}

test("a quiet session warns, then ends", () => {
  assert.deepEqual(run([[IDLE_MS + 1000, false]]), [[IDLE_MS - WARN_IDLE_MS, "warn"], [IDLE_MS, "end"]]);
});

test("RAG talking never counts as quiet, however long it goes on", () => {
  assert.deepEqual(run([[5 * IDLE_MS, true]]), []);
});

test("the stretch restarts when RAG's speech ends", () => {
  // 90 s quiet, a 60 s answer, then quiet: the warning comes 100 s after the answer ends, not 10 s
  const start = 90_000 + 60_000;
  assert.deepEqual(run([[90_000, false], [60_000, true], [IDLE_MS + 1000, false]]),
    [[start + IDLE_MS - WARN_IDLE_MS, "warn"], [start + IDLE_MS, "end"]]);
});

test("the warning clears as soon as RAG starts talking", () => {
  const warnAt = IDLE_MS - WARN_IDLE_MS;
  assert.deepEqual(run([[warnAt + 2000, false], [3000, true]]), [[warnAt, "warn"], [warnAt + 2000 + IDLE_TICK_MS, "ok"]]);
});

test("a busy sample resets the start; a quiet one keeps it", () => {
  assert.deepEqual(idleTick(0, 5000, true), { quietSince: 5000, verdict: "ok" });
  assert.deepEqual(idleTick(1000, 5000, false), { quietSince: 1000, verdict: "ok" });
  assert.equal(idleTick(0, IDLE_MS, false).verdict, "end");
});

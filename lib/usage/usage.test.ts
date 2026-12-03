import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceSince, burnRate, monthProjection, runway } from "./runway.ts";
import { callCost } from "../agent/pricing.ts";
import { parseSSEDeltas } from "../openai.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 10, 12); // Dec 10, noon UTC
const day = (offset: number, v: number) => ({ t: new Date(Date.UTC(2026, 11, 10) + offset * DAY).toISOString(), v });

test("burnRate averages the last full days, skipping today and counting empty days as zero", () => {
  assert.equal(burnRate([day(0, 100), day(-1, 7), day(-3, 7)], NOW, 7), 2);
  assert.equal(burnRate([day(0, 5)], NOW), null);
});

test("balanceSince subtracts spend after the anchor, prorating the anchor day", () => {
  const at = Date.UTC(2026, 11, 8, 12); // noon Dec 8: half that day's spend is after it
  assert.equal(balanceSince(50, at, [day(-3, 9), day(-2, 4), day(-1, 3), day(0, 1)]), 50 - 2 - 3 - 1);
});

test("runway dates the run-out and the top-up, and flags urgency", () => {
  const r = runway(10, 2, NOW);
  assert.equal(r.days, 5);
  assert.equal(r.runOut, new Date(NOW + 5 * DAY).toISOString());
  assert.equal(r.topUpBy, new Date(NOW + 2 * DAY).toISOString());
  assert.equal(r.status, "soon");
  assert.equal(runway(2, 1, NOW).status, "urgent");
  assert.equal(runway(0, 1, NOW).status, "out");
  assert.equal(runway(10, 0, NOW).status, "unknown");
  assert.equal(runway(null, 1, NOW).status, "unknown");
});

test("credits that outlast their reset need no top-up", () => {
  const r = runway(100, 1, NOW, { resetAt: NOW + 10 * DAY });
  assert.equal(r.lastsToReset, true);
  assert.equal(r.status, "ok");
  assert.equal(runway(5, 1, NOW, { resetAt: NOW + 10 * DAY }).lastsToReset, false);
});

test("monthProjection sums this month and extends the daily rate to month end", () => {
  const m = monthProjection([{ t: "2026-11-30T00:00:00.000Z", v: 99 }, day(-1, 3), day(0, 2)], NOW, 1);
  assert.equal(m.toDate, 5);
  assert.equal(m.projected, 5 + 21.5); // 21.5 days from Dec 10 noon to Jan 1
});

test("callCost bills cached input at the cached rate and skips unpriced models", () => {
  assert.ok(Math.abs(callCost("gpt-4o-mini", 1_000_000, 1_000_000, 500_000)! - 0.7125) < 1e-12);
  assert.equal(callCost("text-embedding-3-small", 1_000_000, 0), 0.02);
  assert.equal(callCost("mystery", 1, 1), null);
});

test("parseSSEDeltas keeps the exact input / output / cached split", () => {
  const ev = `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000, prompt_tokens_details: { cached_tokens: 640 } } })}\n\n`;
  const r = parseSSEDeltas(ev);
  assert.equal(r.usage, 1000);
  assert.deepEqual(r.tok, { in: 900, out: 100, cached: 640 });
});

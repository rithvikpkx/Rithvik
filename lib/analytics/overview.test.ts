import assert from "node:assert/strict";
import { test } from "node:test";
import { timeChart } from "./chart.ts";
import { dashboardFixture } from "./fixture.ts";
import { lastFailure, toOverview } from "./overview.ts";
import { PERIODS } from "./shape.ts";

const HOUR = 3_600_000;

test("timeChart: a week of hours becomes two-hour columns, a day keeps hours, nothing breaks when empty", () => {
  const t0 = Date.UTC(2026, 10, 3), times = Array.from({ length: 168 }, (_, i) => new Date(t0 + i * HOUR).toISOString());
  const w = timeChart({ times, now: times.map(() => 1), prev: times.map(() => 0) });
  assert.equal(w.cols, 84);
  assert.deepEqual(w.ticks, ["Nov 3", "Nov 4", "Nov 6", "Nov 8", "Now"]);
  assert.deepEqual(w.tips![1], ["2", "Nov 3, 02:00 UTC · 0 before"]);
  const d = timeChart({ times: times.slice(0, 24), now: Array(24).fill(1) });
  assert.equal(d.cols, 72);
  assert.deepEqual(d.ticks, ["00:00", "06:00", "12:00", "18:00", "Now"]);
  assert.deepEqual(timeChart({ times: [], now: [] }).ticks, ["Now"]);
  assert.deepEqual(timeChart({ times: times.slice(0, 2), now: [0, 1] }).axis, ["1", "", "0"]);
});

test("lastFailure says when and for how long, or that it is still failing", () => {
  const at = (m: number) => new Date(Date.UTC(2026, 10, 9, 5, m)).toISOString();
  const run = [{ t: at(0), ok: true }, { t: at(5), ok: false }, { t: at(10), ok: false }, { t: at(15), ok: true }];
  assert.deepEqual(lastFailure(run), { text: "Failed at 05:05 UTC", sub: "back in 10 min" });
  assert.equal(lastFailure(run.slice(0, 3))!.sub, "still failing");
  assert.equal(lastFailure([{ t: at(0), ok: true }]), null);
});

test("every period draws every figure", () => {
  for (const p of PERIODS) {
    const o = toOverview(dashboardFixture(p));
    for (const k of o.kpis) assert.equal(k.chart.cells.length, k.chart.cols * k.chart.rows, `${p} ${k.key}`);
    assert.equal(o.uptime.pixels.cells.length, 288);
  }
});

test("toOverview shapes the fixture into tiles and drawers", () => {
  const o = toOverview(dashboardFixture("7d"));
  assert.deepEqual(o.kpis.map((k) => k.key), ["people", "questions", "leads", "spend"]);
  assert.ok(o.places.length > 0 && o.depth.length > 0 && o.leads.length > 0);
  assert.ok(Math.abs(o.sources.reduce((s, x) => s + x.pct, 0) - 1) < 1e-9);
  for (const key of ["attention", "sources", "where", "depth", "agent", "leads", "system", "openai", "spend"]) assert.ok(o.drawers[key], key);
  assert.equal(o.fund.tone, "good");
});

test("a billing error becomes an alert that opens the OpenAI drawer", () => {
  const d = dashboardFixture("7d");
  d.costs.errors = ["OpenAI admin key is missing the api.usage.read permission"];
  const o = toOverview(d);
  assert.equal(o.alerts[0].tone, "bad");
  assert.equal(o.alerts[0].drawer, "openai");
});

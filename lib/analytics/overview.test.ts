import { test } from "node:test";
import assert from "node:assert/strict";
import { initials, linePath, packBubbles, ringDash, toOverview, uptimeCells } from "./overview.ts";
import { dashboardFixture } from "./fixture.ts";

test("packBubbles keeps every circle inside the box and apart from the others", () => {
  const items = [274, 41, 22, 18, 12, 9, 7, 5].map((value, i) => ({ code: `C${i}`, label: `Country ${i}`, value }));
  const b = packBubbles(items, 240, 132);
  assert.ok(b.length >= 6);
  for (const x of b) assert.ok(x.x - x.r >= -0.01 && x.x + x.r <= 240.01 && x.y - x.r >= -0.01 && x.y + x.r <= 132.01);
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert.ok(Math.hypot(b[i].x - b[j].x, b[i].y - b[j].y) >= b[i].r + b[j].r);
  assert.equal(b[0].code, "C0"); // the biggest goes first
  assert.deepEqual(packBubbles([], 100, 100), []);
});

test("ringDash lays segments end to end around the ring", () => {
  const r = ringDash([1, 1, 2], 0);
  assert.deepEqual(r.map((x) => x.offset), ["0.00", "-25.00", "-50.00"]);
  assert.equal(r[2].dash, "50.00 50.00");
});

test("uptimeCells marks a cell bad when any check in it failed", () => {
  const checks = Array.from({ length: 84 }, (_, i) => ({ ok: i !== 10 }));
  const cells = uptimeCells(checks, 42);
  assert.equal(cells.length, 42);
  assert.equal(cells[5], "bad");
  assert.equal(cells.filter((c) => c === "bad").length, 1);
  assert.deepEqual(uptimeCells([], 3), ["none", "none", "none"]);
});

test("linePath and initials", () => {
  assert.equal(linePath([0, 10], 10, 100, 20, 0), "M 0.0 20.0 L 100.0 0.0");
  assert.equal(initials("Ada Recruiter"), "AR");
  assert.equal(initials("j.chen@mit.example"), "JC");
});

test("toOverview shapes the fixture into tiles and drawers", () => {
  const o = toOverview(dashboardFixture("7d"));
  assert.deepEqual(o.kpis.map((k) => k.key), ["people", "questions", "leads", "spend"]);
  assert.equal(o.kpis[0].now.length, o.kpis[0].prev?.length);
  assert.ok(o.bubbles.length > 0 && o.funnel.length > 0 && o.leads.length > 0);
  assert.ok(Math.abs(o.sources.reduce((s, x) => s + x.pct, 0) - 1) < 1e-9);
  for (const key of ["attention", "sources", "where", "depth", "agent", "leads", "system", "openai", "elevenlabs", "spend"]) assert.ok(o.drawers[key], key);
  assert.equal(o.gauges.find((g) => g.key === "elevenlabs")?.tone, "warn"); // fixture credits are "soon"
});

test("a billing error becomes an alert that opens the OpenAI drawer", () => {
  const d = dashboardFixture("7d");
  d.costs.errors = ["OpenAI admin key is missing the api.usage.read permission"];
  const o = toOverview(d);
  assert.equal(o.alerts[0].tone, "bad");
  assert.equal(o.alerts[0].drawer, "openai");
});

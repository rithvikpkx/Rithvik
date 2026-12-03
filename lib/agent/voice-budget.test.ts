import test from "node:test";
import assert from "node:assert/strict";
import { BURST_CAP, CAPS, SESSION_WINDOW_S, budgetChecks, budgetClass, isLiveId, type BudgetClass } from "./voice-budget.ts";

test("budgetClass: every listed tool maps to its class; free tools to null; anything else is a side effect", () => {
  const want: Record<string, BudgetClass | null> = {
    render_artifact: "art", read_code: "code", show_code: "code", draw_diagram: "draw", show_xray: "draw",
    check_availability: "cal", suggest_times: "cal", remember_visitor: "note", start_tour: "tour", show_resume: "resume",
    operate: "fx", open_project: "fx", switch_design: "fx", arrange_window: "fx", some_new_tool: "fx",
    local_time: null, tour_control: null, set_copilot: null, forget_me: null,
  };
  for (const [name, c] of Object.entries(want)) assert.equal(budgetClass(name), c, name);
});

test("CAPS: the package's per-conversation table", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(CAPS).map(([k, v]) => [k, v.perSession])), { art: 4, code: 6, draw: 3, cal: 6, note: 6, tour: 3, resume: 6, fx: 40 });
  assert.equal(CAPS.code.perIpHour, 20);
  assert.equal(CAPS.draw.perIpHour, 6);
  assert.equal(CAPS.draw.perHourSite, 60);
});

test("budgetChecks: the burst, then full caps by session, then the hourly IP cap (the spend order)", () => {
  const c = budgetChecks("draw", true);
  // the hourly IP cap comes last, so a conversation's refused calls never reach it
  assert.deepEqual(c.map((x) => [x.bucket, x.keyBy, x.cap, x.windowS]), [
    ["vt-burst", "session", BURST_CAP, 10], ["vt-draw", "session", 3, SESSION_WINDOW_S], ["vt-draw-ip", "ip", 6, 3600],
  ]);
  assert.equal(c[2].global, 60);
  assert.equal(budgetChecks("fx", true).length, 2); // no hourly IP cap
});

test("budgetChecks: an unregistered id gets half caps (at least 1), keyed by IP", () => {
  const c = budgetChecks("fx", false);
  assert.deepEqual([c[0].keyBy, c[1].keyBy, c[1].cap], ["ip", "ip", 20]);
  assert.equal(budgetChecks("draw", false)[1].cap, 1);
  assert.equal(budgetChecks("tour", false)[1].cap, 1);
});

test("each bucket always uses one window (the RPC prunes by it)", () => {
  const seen = new Map<string, number>();
  for (const c of Object.keys(CAPS) as BudgetClass[]) for (const reg of [true, false]) for (const x of budgetChecks(c, reg)) {
    assert.equal(seen.get(x.bucket) ?? x.windowS, x.windowS, x.bucket);
    seen.set(x.bucket, x.windowS);
  }
});

test("isLiveId accepts only a v4 UUID", () => {
  assert.ok(isLiveId("3b241101-e2bb-4255-8caf-4136c566a962"));
  for (const bad of ["", "nope", "3b241101-e2bb-1255-8caf-4136c566a962", "3B241101-E2BB-4255-8CAF-4136C566A962", 42, null]) assert.ok(!isLiveId(bad), String(bad));
});

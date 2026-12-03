import test from "node:test";
import assert from "node:assert/strict";
import { screenCalls, toolDefs, validateToolCall, type Allowed } from "./tools.ts";

const A: Allowed = { projects: [], roles: [], games: [], looks: [], places: [] };
const call = (args: string, id = "f1") => ({ id, name: "forget_me", arguments: args });

test("forget_me: defined with no parameters", () => {
  const d = toolDefs(A).find((t) => t.function.name === "forget_me");
  assert.ok(d);
  assert.deepEqual((d.function.parameters as { properties: object }).properties, {});
});

test("forget_me: validation keeps no arguments and rejects malformed JSON", () => {
  assert.deepEqual(validateToolCall(call(""), A), { id: "f1", name: "forget_me", args: {} });
  assert.deepEqual(validateToolCall(call('{"everything":"yes","visitor":"someone-else"}'), A), { id: "f1", name: "forget_me", args: {} }, "the model can't point it at anyone");
  assert.equal(validateToolCall(call("{nope"), A), null);
  assert.equal(validateToolCall(call("[1]"), A), null);
});

test("forget_me: screenCalls runs ctx.forget once and words the honest reply", async () => {
  let runs = 0;
  const done = await screenCalls([call("{}")], A, new Date(), undefined, { forget: async () => { runs++; return true; } });
  assert.equal(runs, 1);
  assert.equal(done.kept[0].result, "Forgot this visitor");
  assert.match(done.replies[0].content, /^Forgotten\. .*privacy page.*email Rithvik/);

  // the owner and evals have no ctx.forget: nothing runs, and the reply says nothing was remembered
  const none = await screenCalls([call("{}")], A);
  assert.equal(none.kept[0].result, "Nothing remembered");
  assert.match(none.replies[0].content, /^Nothing is remembered/);
});

test("forget_me: not a side effect, so it never takes an action slot", async () => {
  const calls = [call("{}", "a"), { id: "b", name: "open_resume", arguments: "{}" }, { id: "c", name: "open_recruiter_mode", arguments: "{}" }];
  const { kept } = await screenCalls(calls, A, new Date(), undefined, { forget: async () => true });
  assert.deepEqual(kept.map((k) => k.id), ["a", "b", "c"]);
});

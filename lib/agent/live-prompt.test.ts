import test from "node:test";
import assert from "node:assert/strict";
import { WHITEBOARD, XRAY_RULE, liveBackendInstructions, liveInstructions } from "./live-prompt.ts";

test("live prompts: the whiteboard and X-ray rules are in both layers, the old no-names rule is gone", () => {
  for (const p of [liveInstructions("Warm.", "a normal pace"), liveBackendInstructions("Profile", "Calendar")]) {
    assert.ok(p.includes(WHITEBOARD), "whiteboard rule");
    assert.ok(p.includes(XRAY_RULE), "x-ray rule");
    assert.ok(!/Never name the models|say only that you're RAG/.test(p));
  }
  assert.match(WHITEBOARD, /The whiteboard is just for Rithvik's work\. Want me to sketch how <a project> fits together\?/);
});

test("live prompts: the voice layer knows Wingsuit, and that walks speak for themselves", () => {
  const p = liveInstructions("Warm.", "a normal pace");
  assert.match(p, /WINGSUIT is your way of working the page/);
  assert.match(p, /Questions about Wingsuit.*in scope/);
  assert.match(p, /things shown one by one\): the site speaks each step itself/);
  assert.match(liveBackendInstructions("Profile", "Calendar"), /- show_each shows looks, projects or roles one by one/);
});

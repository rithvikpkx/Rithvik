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

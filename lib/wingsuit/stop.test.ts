import test from "node:test";
import assert from "node:assert/strict";
import { besidesStop, stopIn } from "./stop.ts";

test("stopIn: the ways the owner said it, and the ways that aren't it", () => {
  for (const t of ["You can stop", "stop, stop, stop the mouse", "Actually stop, just cancel the tour", "Cancel it close it", "Thanks, you can stop that now Uh, cancel the resume", "never mind", "Okay that's enough", "stop switching the themes", "Stop."]) assert.equal(stopIn(t), "stop", t);
  for (const t of ["Just pause on Cloud Chamber, it's fine", "hold on", "pause the tour"]) assert.equal(stopIn(t), "pause", t);
  for (const t of ["Next, and don't wait for me to say next, just keep going without asking", "don't stop", "keep going until I say stop", "how do I stop the tour?", "pause the record", "stop the music", "stop commenting", "switch to Mercury", "cancel my meeting", "I took the bus stop photo", ""]) assert.equal(stopIn(t), null, t);
});
test("besidesStop: what else was asked in the same breath", () => {
  for (const t of ["You can stop", "stop, stop, stop the mouse", "Okay, stop it, thanks", "just pause", "stop right there", "pause on that"]) assert.equal(besidesStop(t), "", t);
  assert.equal(besidesStop("Just pause on Cloud Chamber, it's fine"), "pause on cloud chamber");
  assert.equal(besidesStop("stop. Go to the resume"), "go to the resume");
  assert.equal(besidesStop("Cancel it, close it"), "close it");
});

import test from "node:test";
import assert from "node:assert/strict";
import { GRACE_MS, brokenPromise, claimAfterCommand, claimOf } from "./promise.ts";

test("claimOf: promises to act", () => {
  for (const s of ["I'll switch the theme now.", "Okay, I’ll go ahead and open the resume.", "Sure! Switching to Mercury.", "On it.", "Let me pull up BoilerFrame.", "Let me take you to his experience.", "I'm opening it."])
    assert.equal(claimOf(s), "promise", s);
});
test("claimOf: offering to put something right is a promise", () => {
  for (const s of ["Sorry, let me fix that.", "I'll undo that."]) assert.equal(claimOf(s), "promise", s);
});
test("claimOf: claims of something done", () => {
  for (const s of ["I've switched it to Glyph.", "Done, I just opened the resume."]) assert.equal(claimOf(s), "done", s);
});
test("claimOf: offers, questions and plain talk are not claims", () => {
  for (const s of ["Want me to open the resume?", "I'll open it if you like.", "I can switch the look for you.", "He opened a studio in 2024.", "I'll be here.", "Should I show you the code?", "One sec, still on it.", ""])
    assert.equal(claimOf(s, true), null, s);
});
test("claimOf: an unfinished sentence waits until it settles", () => {
  assert.equal(claimOf("I'll switch it"), null);
  assert.equal(claimOf("I'll switch it", true), "promise");
});
test("claimAfterCommand: any plain yes counts, a question or a refusal doesn't", () => {
  for (const s of ["Sure — I’ll set that right up.", "You got it.", "Playing it now."]) assert.equal(claimAfterCommand(s), "promise", s);
  for (const s of ["Which record would you like?", "Sorry, I can’t do that here.", "Sure", ""]) assert.equal(claimAfterCommand(s), null, s);
  assert.equal(claimAfterCommand("Sure", true), "promise");
});
test("brokenPromise: only when nothing ran for this request, after the grace period", () => {
  const t = { now: 10_000, claimAt: 10_000 - GRACE_MS, askAt: 5000, toolAt: -Infinity };
  assert.equal(brokenPromise("promise", t), true);
  assert.equal(brokenPromise(null, t), false);
  assert.equal(brokenPromise("promise", { ...t, claimAt: 9000 }), false);
  assert.equal(brokenPromise("promise", { ...t, toolAt: 7000 }), false); // it did run
  const later = { now: 60_000, claimAt: 50_000, askAt: 45_000, toolAt: 35_000 };
  assert.equal(brokenPromise("promise", later), true); // an earlier request's tool doesn't cover this one
  assert.equal(brokenPromise("done", later), false); // but "I've opened it" may be about it
});

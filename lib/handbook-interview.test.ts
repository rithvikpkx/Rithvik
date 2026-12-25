import assert from "node:assert/strict";
import { test } from "node:test";
import type { Question } from "./handbook.ts";
import { askedNow, interviewerPrompt, pickInterviewer, readScore, tally } from "./handbook-interview.ts";

const Q = (q: string, answer = "Because."): Question => ({ key: `d.${q}`, doc: "d", short: "D", sec: "likely-questions", q, answer });
const list = [Q("How do you handle prompt injection?"), Q("Why not fine-tune?"), Q("Why did you choose HNSW?")];

test("askedNow follows rephrased questions forward, never back", () => {
  assert.equal(askedNow("Hi, thanks for coming.", list, -1), -1);
  assert.equal(askedNow("So, how did you handle prompt injection there?", list, -1), 0);
  assert.equal(askedNow("Got it. And why did you choose HNSW over the others?", list, 0), 2);
  assert.equal(askedNow("how do you handle prompt injection", list, 1), 1);
  assert.equal(askedNow("why is that", list, 0), 0);
});

test("the brief carries every question and only the asked-for kind of feedback", () => {
  const p = interviewerPrompt({ who: "skeptic", each: false, pace: "a pace", questions: list });
  for (const q of list) assert.ok(p.includes(q.q));
  assert.match(p, /Give no feedback/); assert.doesNotMatch(interviewerPrompt({ who: "x", each: true, pace: "a pace", questions: list }), /Give no feedback/);
  assert.equal(pickInterviewer("nope").id, "engineer");
});

test("readScore keeps what is well formed", () => {
  const s = readScore(JSON.stringify({ items: [{ n: 1, asked: true, covered: ["a", 4, " "], missed: ["b", "c"] }, { n: 2, asked: false, covered: ["x"] }, { n: 9, covered: ["y"] }], tip: " Slow down. " }), list)!;
  assert.deepEqual(s.items.map((x) => [x.q, x.covered, x.missed]), [[list[0].q, ["a"], ["b", "c"]]]);
  assert.deepEqual(tally(s), { made: 1, total: 3 }); assert.equal(s.tip, "Slow down.");
  assert.equal(readScore("not json", list), null); assert.equal(readScore("null", list), null); assert.equal(readScore('{"items":3}', list), null);
});

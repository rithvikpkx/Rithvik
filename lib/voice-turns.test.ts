import { test } from "node:test";
import assert from "node:assert/strict";
import { GAP_MS, feedDelta, flushTurns, liveTurns, type TurnOp, type Who } from "./voice-turns.ts";

/** Replays [who, delta, ms] deltas through one state, then a flush; returns the rows as the transcript would show them
 *  (in order, with their final text) and the logged turns. */
function replay(deltas: [Who, string, number][], flush = true) {
  const s = liveTurns();
  const rows: { who: Who; text: string; open: boolean }[] = [];
  const turns: { q: string; a: string }[] = [];
  const cur: Partial<Record<Who, number>> = {};
  const apply = (ops: TurnOp[]) => {
    for (const op of ops) {
      if (op.t === "open") cur[op.who] = rows.push({ who: op.who, text: op.text, open: true }) - 1;
      else if (op.t === "text") rows[cur[op.who]!].text = op.text;
      else if (op.t === "close") { rows[cur[op.who]!].open = false; delete cur[op.who]; }
      else turns.push({ q: op.q, a: op.a });
    }
  };
  for (const [who, d, at] of deltas) apply(feedDelta(s, who, d, at));
  if (flush) apply(flushTurns(s));
  return { rows, turns, s };
}

test("plain alternating turns make one row each and one logged turn per answer", () => {
  const { rows, turns } = replay([
    ["user", " Who is", 0], ["user", " Rithvik?", 200],
    ["agent", " He is", 2000], ["agent", " a student.", 2300],
    ["user", " Cool, what", 5000], ["user", " else?", 5200],
    ["agent", " He builds", 7000], ["agent", " things.", 7300],
  ]);
  assert.deepEqual(rows.map((r) => [r.who, r.text]), [
    ["user", "Who is Rithvik?"], ["agent", "He is a student."], ["user", "Cool, what else?"], ["agent", "He builds things."],
  ]);
  assert.deepEqual(turns, [{ q: "Who is Rithvik?", a: "He is a student." }, { q: "Cool, what else?", a: "He builds things." }]);
  assert.ok(rows.every((r) => !r.open), "flush closes every row");
});

test("interleaved deltas during a barge-in stay one row per speaker", () => {
  const { rows, turns } = replay([
    ["user", "Wasn't talking to you.", 0],
    ["agent", "Okay, one moment.", 300],
    ["user", " [laugh", 500], ["agent", " I can set up", 600], ["user", "] So", 700], ["agent", " a message", 800],
    ["user", " much", 900], ["agent", " to Rithvik.", 1000], ["user", " to set up", 1100],
  ]);
  assert.deepEqual(rows.map((r) => [r.who, r.text]), [
    ["user", "Wasn't talking to you. [laugh] So much to set up"],
    ["agent", "Okay, one moment. I can set up a message to Rithvik."],
  ]);
  assert.deepEqual(turns, [{ q: "Wasn't talking to you. [laugh] So much to set up", a: "Okay, one moment. I can set up a message to Rithvik." }]);
});

test("the split laughter tag lands in one row", () => {
  const { rows } = replay([["user", "[laugh", 0], ["agent", "Ha", 100], ["user", "] So", 400]]);
  assert.equal(rows.find((r) => r.who === "user")?.text, "[laugh] So");
});

test("a question accumulates across several visitor rows instead of being overwritten", () => {
  // the visitor cuts in twice, with a pause between, over a long answer; the next answer replies to both
  const { rows, turns } = replay([
    ["agent", "Here is a long answer", 0], ["agent", " still going", 300],
    ["user", "Hold on,", 400],
    ["agent", " and more", 600], ["agent", " and more", 900], ["agent", " and", 1200], ["agent", " more", 1500], ["agent", " and", 1800],
    ["user", " one thing", 2000], ["agent", " done.", 2100], ["user", " please.", 2300],
    ["agent", "Sure, the thing is X.", 4000],
  ]);
  assert.deepEqual(rows.map((r) => [r.who, r.text]), [
    ["agent", "Here is a long answer still going and more and more and more and done."],
    ["user", "Hold on,"], ["user", "one thing please."],
    ["agent", "Sure, the thing is X."],
  ]);
  assert.deepEqual(turns, [
    { q: "", a: "Here is a long answer still going and more and more and more and done." },
    { q: "Hold on, one thing please.", a: "Sure, the thing is X." },
  ]);
});

test("a barge-in during an answer is the next answer's question, not this one's", () => {
  const { rows, turns } = replay([
    ["user", "How did he build you?", 0],
    ["agent", "Using Next.js,", 1500], ["agent", " TypeScript,", 2000],
    ["user", " Wait, what about", 2200], ["agent", " Supabase", 2300], // talking over the end of the answer
    ["user", " the voice?", 2600],
    ["agent", "The voice is GPT-Live.", 4500],
  ]);
  assert.deepEqual(rows.map((r) => r.who), ["user", "agent", "user", "agent"]);
  assert.deepEqual(turns, [
    { q: "How did he build you?", a: "Using Next.js, TypeScript, Supabase" },
    { q: "Wait, what about the voice?", a: "The voice is GPT-Live." },
  ]);
});

test("flush with only visitor speech still logs it, and a second flush does nothing", () => {
  const { turns, s } = replay([["user", "Hello?", 0], ["user", " Anyone there?", 300]]);
  assert.deepEqual(turns, [{ q: "Hello? Anyone there?", a: "" }]);
  assert.deepEqual(flushTurns(s), []);
});

test("an agent pause with no visitor speech (a tool call) keeps one answer row", () => {
  const { rows } = replay([["agent", "One moment.", 0], ["agent", " Done, it's open.", 0 + GAP_MS * 5]]);
  assert.deepEqual(rows.map((r) => r.text), ["One moment. Done, it's open."]);
});

test("whitespace starts no row and leading spaces are trimmed only at a row's start", () => {
  const { rows } = replay([["agent", " ", 0], ["agent", "  Hello", 10], ["agent", " world", 20]]);
  assert.deepEqual(rows.map((r) => r.text), ["Hello world"]);
});

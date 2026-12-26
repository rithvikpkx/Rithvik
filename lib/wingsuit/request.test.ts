import test from "node:test";
import assert from "node:assert/strict";
import { changesPage, readAsk, saidMore, showsMore, undoHistory } from "./request.ts";

const NOW = 1_000_000, last = { q: "play Gold on the deck", at: NOW - 5000 };

test("readAsk: a correction carries the request it is about, typed or spoken", () => {
  const a = readAsk(" you didn't pick the song ", { last, now: NOW, quick: null, command: false });
  assert.equal(a.about, "play Gold on the deck");
  assert.ok(a.page && a.goal.includes("play Gold on the deck") && a.text === "you didn't pick the song");
});
test("readAsk: a stale or missing request, or a plain command, is no correction", () => {
  const o = { now: NOW, quick: null, command: false };
  assert.deepEqual(readAsk("you didn't pick the song", { ...o, last: { ...last, at: NOW - 91_000 } }), { text: "you didn't pick the song", goal: "you didn't pick the song", quick: null, about: undefined, page: false });
  assert.equal(readAsk("you didn't pick the song", { ...o, last: null }).page, false);
  assert.equal(readAsk("open the resume", { ...o, last, command: true }).about, undefined);
  assert.equal(readAsk("undo", { ...o, last, quick: { do: "undo" } }).page, true);
});
test("saidMore: nodding along isn't a new request", () => {
  for (const t of ["", " Okay, thanks.", "Yeah great!", "Uh, cool."]) assert.equal(saidMore(t), false, t);
  for (const t of ["Now open the resume", "okay and the music", "ouvre le CV"]) assert.ok(saidMore(t), t);
});
test("tools: what changes the page, and what may not run over a walk", () => {
  assert.ok(changesPage("use_site") && changesPage("open_project") && !changesPage("local_time") && !changesPage("read_code"));
  assert.ok(showsMore("switch_design", {}) && showsMore("operate", { target: "case", action: "next" }));
  assert.ok(!showsMore("operate", { target: "deck", action: "next" }) && !showsMore("tour_control", { action: "next" }));
});

test("undo: newest request first, its last change first, one request at a time", async () => {
  const h = undoHistory(), log: string[] = [], add = (s: string) => h.add(() => { log.push(s); });
  add("window");
  const end = h.begin();
  add("a"); add("b");
  end();
  add("look");
  assert.deepEqual([await h.undo(), await h.undo(), await h.undo(), await h.undo()], ["done", "done", "done", "nothing"]);
  assert.deepEqual(log, ["look", "b", "a", "window"]);
});
test("undo: skips requests that changed nothing and what was already taken back", async () => {
  const h = undoHistory(); let n = 0;
  h.add(() => { n++; });
  h.begin()();
  h.add(() => false);
  assert.equal(await h.undo(), "done");
  assert.equal(n, 1);
});
test("undo: says so when the newest thing has no way back, instead of undoing an older one", async () => {
  const h = undoHistory(); let n = 0;
  h.add(() => { n++; });
  h.stuck();
  assert.equal(await h.undo(), "cant");
  assert.equal(n, 0);
  assert.equal(await h.undo(), "done");
  const end = h.begin(); h.add(() => {}); h.stuck(); end();
  assert.equal(await h.undo(), "partly");
});
test("undo: an older request finishing late doesn't close the newer one", async () => {
  const h = undoHistory(), log: string[] = [], old = h.begin(), now = h.begin();
  h.add(() => { log.push("1"); }); old(); h.add(() => { log.push("2"); }); now();
  assert.equal(await h.undo(), "done");
  assert.deepEqual(log, ["2", "1"]);
});
test("undo: waits for each change before the next, and a failed one is reported", async () => {
  const h = undoHistory(), log: string[] = [], end = h.begin();
  h.add(() => { log.push("close"); });
  h.add(() => new Promise<void>((r) => { setTimeout(() => { log.push("slide"); r(); }, 5); }));
  h.add(() => Promise.reject(new Error("gone")));
  end();
  assert.equal(await h.undo(), "partly");
  assert.deepEqual(log, ["slide", "close"]);
});

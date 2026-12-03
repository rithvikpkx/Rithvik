import test from "node:test";
import assert from "node:assert/strict";
import { newFrame } from "./frame.ts";
import { Sources } from "./sources.ts";

test("the live preview survives any number of exports under fresh keys", () => {
  const s = new Sources(3);
  s.set("s1", newFrame(2, 2));
  for (let i = 0; i < 10; i++) {
    assert.ok(s.get("s1"), `preview gone after ${i} exports`); // every preview render reads it
    s.set(`x${i}`, newFrame(4, 4));
  }
  assert.ok(s.get("s1"));
  assert.equal(s.size, 3);
});

test("a fixed export key replaces itself and drop frees it", () => {
  const s = new Sources(3);
  s.set("s1", newFrame(2, 2));
  s.set("export", newFrame(4, 4));
  s.set("export", newFrame(4, 4));
  assert.equal(s.size, 2);
  s.delete("export");
  assert.equal(s.size, 1);
  assert.equal(s.get("export"), undefined);
});

test("over the cap, the least recently used goes first", () => {
  const s = new Sources(2);
  s.set("a", newFrame(1, 1));
  s.set("b", newFrame(1, 1));
  s.get("a"); // a is now the most recent
  s.set("c", newFrame(1, 1));
  assert.ok(s.get("a"));
  assert.equal(s.get("b"), undefined);
});

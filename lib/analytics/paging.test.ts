import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGE_ROWS, readPaged } from "./paging.ts";

/** A fake query over `rows` that honours `.range(from, to)` and the server's per-response row cap. */
const fake = (rows: number[], calls: [number, number][] = []) => (from: number, to: number) => {
  calls.push([from, to]);
  return Promise.resolve({ data: rows.slice(from, Math.min(to + 1, from + PAGE_ROWS)), error: null });
};

test("readPaged reads past the 1000-row cap, in the query's order, up to max", async () => {
  const newestFirst = Array.from({ length: 2500 }, (_, i) => 2500 - i);
  const calls: [number, number][] = [];
  const got = await readPaged(fake(newestFirst, calls), 2200);
  assert.equal(got.length, 2200);
  assert.equal(got[0], 2500); // the newest row survives the cut
  assert.equal(got.at(-1), 301);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2199]]);
});

test("readPaged stops at a short page and rethrows errors", async () => {
  const calls: [number, number][] = [];
  assert.deepEqual(await readPaged(fake([3, 2, 1], calls), 5000), [3, 2, 1]);
  assert.equal(calls.length, 1);
  await assert.rejects(readPaged(() => Promise.resolve({ data: null, error: new Error("boom") }), 10), /boom/);
});

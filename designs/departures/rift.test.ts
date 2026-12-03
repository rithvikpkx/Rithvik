import { test } from "node:test";
import assert from "node:assert/strict";
import { hash2, riftGrid, riftPaths, riftProgress } from "./rift.ts";

const G = riftGrid(400, 300, 20, 220, 300);

test("the grid covers the box and every distance is non-negative", () => {
  assert.equal(G.cols, 20);
  assert.equal(G.rows, 15);
  assert.equal(G.dist.length, 300);
  assert.ok(Array.from(G.dist).every((d) => d >= 0 && d <= G.max));
});

test("the same box always tears the same way", () => {
  const H = riftGrid(400, 300, 20, 220, 300);
  assert.deepEqual(Array.from(H.dist), Array.from(G.dist));
  assert.equal(hash2(3, 4), hash2(3, 4));
});

test("at 0 the hero is whole: one run per row, no edge, no holes", () => {
  const p = riftPaths(G, 0);
  assert.equal(p.holes, 0);
  assert.equal(p.edge, "");
  assert.equal(p.keep.split("M").length - 1, G.rows);
});

test("at 1 nothing is left", () => {
  const p = riftPaths(G, 1);
  assert.equal(p.holes, G.cols * G.rows);
  assert.equal(p.keep, "");
  assert.equal(p.edge, "");
});

test("midway there are holes ringed by burning cells, and holes only grow with progress", () => {
  const a = riftPaths(G, 0.35), b = riftPaths(G, 0.6);
  assert.ok(a.holes > 0 && a.holes < G.cols * G.rows);
  assert.ok(a.edge.length > 0 && a.glow.length > 0);
  assert.ok(b.holes >= a.holes);
});

test("the tear opens near its line first", () => {
  const near = G.dist[Math.floor(220 / 20) * G.cols + 9], far = G.dist[0 * G.cols + 9];
  assert.ok(near < far);
});

test("progress waits for the hero's foot, then runs to 1 before the next section reaches the header", () => {
  // a 900px hero on a 900px screen, 64px header, 300px overlap
  assert.equal(riftProgress(0, 900, 900, 64, 300), 0);
  assert.ok(riftProgress(200, 900, 900, 64, 300) > 0.3);
  assert.equal(riftProgress(536, 900, 900, 64, 300), 1);
  // a tall phone hero: nothing until its foot is on screen
  assert.equal(riftProgress(100, 1100, 800, 56, 200), 0);
  assert.ok(riftProgress(400, 1100, 800, 56, 200) > 0);
});

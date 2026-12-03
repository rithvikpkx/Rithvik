import test from "node:test";
import assert from "node:assert/strict";
import { BOX_H, BOX_W, layoutDiagram, type LayoutBox } from "./diagram-layout.ts";

const ns = (...ids: string[]) => ids.map((id) => ({ id }));
const es = (...pairs: string[]) => pairs.map((p) => { const [from, to] = p.split(">"); return { from, to }; });
const overlap = (a: LayoutBox, b: LayoutBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const noOverlaps = (boxes: LayoutBox[]) => { for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(!overlap(a, b), `${a.id} overlaps ${b.id}`); };

test("layout: a chain runs left to right, one box per layer, in the caller's order", () => {
  const l = layoutDiagram(ns("a", "b", "c"), es("a>b", "b>c"));
  assert.deepEqual(l.boxes.map((b) => [b.id, b.layer]), [["a", 0], ["b", 1], ["c", 2]]);
  assert.ok(l.boxes[0].x < l.boxes[1].x && l.boxes[1].x < l.boxes[2].x);
  assert.ok(l.boxes.every((b) => b.w === BOX_W && b.h === BOX_H));
  // a forward arrow leaves the source's right side and lands on the target's left side
  const a = l.arrows[0];
  assert.ok(a.x1 >= l.boxes[0].x + BOX_W && a.x2 <= l.boxes[1].x && !a.back);
});

test("layout: longest path decides the layer", () => {
  const l = layoutDiagram(ns("a", "b", "c", "d"), es("a>b", "b>c", "a>c", "c>d"));
  assert.deepEqual(Object.fromEntries(l.boxes.map((b) => [b.id, b.layer])), { a: 0, b: 1, c: 2, d: 3 });
});

test("layout: cycles terminate; back edges are drawn but ignored for layering", () => {
  const l = layoutDiagram(ns("a", "b", "c"), es("a>b", "b>c", "c>a"));
  assert.deepEqual(l.boxes.map((b) => b.layer), [0, 1, 2]);
  assert.equal(l.arrows.length, 3);
  assert.deepEqual(l.arrows.map((a) => a.back), [false, false, true]);
  const two = layoutDiagram(ns("a", "b", "c"), es("a>b", "b>a", "b>c"));
  const [ab, ba] = two.arrows;
  assert.ok(Math.hypot(ab.x1 - ba.x2, ab.y1 - ba.y2) > 5, "a two-way pair is two visible arrows");
  // a cycle with no source at all still lays out
  const loop = layoutDiagram(ns("x", "y"), es("x>y", "y>x"));
  assert.equal(loop.boxes.length, 2);
});

test("layout: twelve boxes, sixteen arrows, no overlaps; unknown and self edges skipped", () => {
  const ids = Array.from({ length: 12 }, (_, i) => `n${i}`);
  const edges = Array.from({ length: 16 }, (_, i) => ({ from: ids[i % 12], to: ids[(i * 5 + 3) % 12] }));
  const l = layoutDiagram(ns(...ids), [...edges, { from: "n0", to: "zz" }, { from: "n1", to: "n1" }]);
  assert.equal(l.boxes.length, 12);
  noOverlaps(l.boxes);
  assert.ok(l.arrows.every((a) => a.to !== "zz" && a.from !== a.to));
  assert.ok(l.boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= l.width && b.y + b.h <= l.height));
});

test("layout: the barycentre pass puts children beside their parents", () => {
  // p1's child and p0's child are listed in the opposite order; one pass swaps them to cut the crossing
  const l = layoutDiagram(ns("p0", "p1", "c1", "c0"), es("p0>c0", "p1>c1"));
  const y = Object.fromEntries(l.boxes.map((b) => [b.id, b.y]));
  assert.ok(y.c0 < y.c1);
  noOverlaps(l.boxes);
  assert.deepEqual(l.boxes.map((b) => b.id), ["p0", "p1", "c1", "c0"], "boxes come back in the spoken order");
});

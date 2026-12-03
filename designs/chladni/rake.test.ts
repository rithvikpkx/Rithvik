import { test } from "node:test";
import assert from "node:assert/strict";
import { TINES, centreD, gapFor, head, hintPoint, inIsle, pull, tinesD, towFor, type Isle, type Vertex } from "./rake.ts";

test("groove spacing and handle length scale with the garden and stay in range", () => {
  assert.equal(gapFor(320), 5);
  assert.equal(gapFor(640), 8);
  assert.equal(gapFor(2000), 10);
  assert.equal(towFor(5), 14);
  assert.equal(towFor(10), 24);
});

test("the head does not move while the handle has slack", () => {
  const h = head(100, 100);
  assert.deepEqual(pull(h, 110, 105, 20), []);
  assert.equal(h.has, false);
  assert.deepEqual([h.x, h.y], [100, 100]);
});

test("a pull tows the head to one handle's length behind the pointer, in short strides", () => {
  const h = head(0, 0), vs = pull(h, 100, 0, 20);
  assert.ok(Math.abs(Math.hypot(100 - h.x, 0 - h.y) - 20) < 0.02);
  assert.equal(vs[0].brk, true); // the stroke starts where the head lay
  assert.deepEqual([vs[0].x, vs[0].y], [0, 0]);
  assert.ok(vs.slice(1).every((v) => !v.brk));
  for (let i = 1; i < vs.length; i++) assert.ok(Math.hypot(vs[i].x - vs[i - 1].x, vs[i].y - vs[i - 1].y) <= 4 + 1e-9);
  for (const v of vs) assert.ok(Math.abs(Math.hypot(v.nx, v.ny) - 1) < 1e-9);
  assert.ok(Math.abs(vs[1].nx) < 1e-9 && Math.abs(vs[1].ny - 1) < 1e-9); // pulled along +x: the tines spread along y
});

test("the head trails a turning pointer smoothly: its heading never jumps on a gentle curve", () => {
  const h = head(0, 0), all: Vertex[] = [];
  for (let i = 1; i <= 60; i++) { const a = (i / 60) * Math.PI; all.push(...pull(h, 200 * Math.sin(a), 200 * (1 - Math.cos(a)), 20)); }
  assert.ok(all.length > 50);
  assert.equal(all.filter((v) => v.brk).length, 1);
  for (let i = 2; i < all.length; i++) assert.ok(all[i].nx * all[i - 1].nx + all[i].ny * all[i - 1].ny > 0.9);
});

test("a sharp reversal starts a new stroke instead of twisting the tines", () => {
  const h = head(0, 0);
  pull(h, 100, 0, 20);
  const back = pull(h, 0, 0, 20); // the pointer jumps to the far side of the head
  assert.equal(back[0].brk, true);
  assert.deepEqual([back[0].x, back[0].y].map(Math.round), [80, 0]);
});

test("path data: one centre line, one polyline per tine, a break restarts every one of them", () => {
  const vs: Vertex[] = [
    { x: 0, y: 0, nx: 0, ny: 1, brk: true }, { x: 4, y: 0, nx: 0, ny: 1, brk: false },
    { x: 20, y: 0, nx: 0, ny: -1, brk: true }, { x: 16, y: 0, nx: 0, ny: -1, brk: false },
  ];
  assert.equal(centreD(vs), "M0.0 0.0L4.0 0.0M20.0 0.0L16.0 0.0");
  const d = tinesD(vs, 10);
  assert.equal((d.match(/M/g) ?? []).length, TINES * 2);
  assert.equal((d.match(/L/g) ?? []).length, TINES * 2);
  assert.ok(d.startsWith("M0.0 -20.0L4.0 -20.0M20.0 20.0L16.0 20.0")); // the outer tine, two grooves' width off the centre
  assert.equal(tinesD([], 10), "");
});

test("the rake is lifted over a stone or the text block, and a little around them when asked", () => {
  const box: Isle = { kind: "box", x: 10, y: 10, w: 100, h: 50, r: 8 };
  assert.equal(inIsle(box, 50, 30), true);
  assert.equal(inIsle(box, 115, 30), false);
  assert.equal(inIsle(box, 115, 30, 6), true);
  const stone: Isle = { kind: "stone", cx: 0, cy: 0, rx: 40, ry: 20, rot: 90 }; // turned a quarter: tall, not wide
  assert.equal(inIsle(stone, 0, 35), true);
  assert.equal(inIsle(stone, 35, 0), false);
  assert.equal(inIsle(stone, 22, 0, 4), true);
});

test("the hint stroke stays inside the garden, left to right along its foot", () => {
  for (const [w, h, wide] of [[1100, 540, true], [284, 700, false]] as const) {
    let last = -1;
    for (let i = 0; i <= 20; i++) {
      const p = hintPoint(i / 20, w, h, wide);
      assert.ok(p.x > last && p.x > 0 && p.x < w);
      assert.ok(p.y > h * 0.6 && p.y < h - 12);
      last = p.x;
    }
  }
});

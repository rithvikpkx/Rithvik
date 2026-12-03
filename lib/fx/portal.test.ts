import test from "node:test";
import assert from "node:assert/strict";
import { archAt, archInset, innerAt, partAt, restArch, zoomAt } from "./portal.ts";

const W = 1280, H = 800;
const m = restArch(300, 600, H);

test("the resting arch is a tall doorway standing on the link", () => {
  assert.ok(m.h > m.w);
  assert.equal(m.y + m.h, 600);
  assert.ok(Math.abs(m.x + m.w / 2 - 300) < 1e-9);
});

test("the arch starts closed, sits at rest after the pop, and ends past every edge", () => {
  const a0 = archAt(0, m, W, H);
  assert.ok(a0.w < 1 && a0.h < 1);
  const rest = archAt(0.26, m, W, H);
  assert.ok(Math.abs(rest.w - m.w) < 0.5 && Math.abs(rest.h - m.h) < 0.5);
  assert.ok(Math.abs(rest.rt - rest.w / 2) < 1e-6); // a full semicircle on top
  const end = archAt(1, m, W, H);
  assert.ok(end.x < 0 && end.y < 0 && end.x + end.w > W && end.y + end.h > H);
  assert.equal(end.rt, 0);
  assert.equal(end.rb, 0);
});

test("the arch grows monotonically once it leaps", () => {
  let last = archAt(0.38, m, W, H).w;
  for (let p = 0.4; p <= 1; p += 0.02) { const w = archAt(p, m, W, H).w; assert.ok(w >= last - 1e-9); last = w; }
});

test("the inset string clips the whole screen at the end", () => {
  assert.match(archInset(archAt(1, m, W, H), W, H), /^inset\(-16\.00px -16\.00px -16\.00px -16\.00px round 0\.00px/);
});

test("the page inside lands flat and full size; letters part; the page behind zooms", () => {
  const end = innerAt(1, archAt(1, m, W, H), m, W, H);
  assert.equal(end.s, 1);
  assert.ok(Math.abs(end.tx) < 1e-9 && Math.abs(end.ty) < 1e-9 && end.ry === 0 && end.rx === 0);
  assert.ok(innerAt(0.2, archAt(0.2, m, W, H), m, W, H).s < 1);
  assert.equal(partAt(0), 0);
  assert.equal(partAt(1), 1);
  assert.equal(zoomAt(0), 1);
  assert.ok(zoomAt(1) > 1.5);
});

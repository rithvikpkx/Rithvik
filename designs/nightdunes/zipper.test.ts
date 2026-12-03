import { test } from "node:test";
import assert from "node:assert/strict";
import { N, edgePath, flapClip, seamTail, settle, swing, toothOffset, zipEdges, zipLayout } from "./zipper.ts";

const Z = zipLayout(960, 620);

test("the layout keeps the slider on the flap and a strip of canvas at each side", () => {
  for (const [w, h] of [[960, 620], [340, 560], [1300, 700]]) {
    const z = zipLayout(w, h);
    assert.ok(z.y0 > 0 && z.y0 < z.y1 && z.y1 < h);
    assert.ok(z.G > 0 && z.G < w / 2 - 20);
    assert.ok(z.tp >= 5 && z.tp <= 10.5);
    assert.equal(z.cx, w / 2);
  }
});

test("the opening is closed at the slider, widens upward and never passes the side strips", () => {
  for (const p of [0, 0.25, 0.5, 0.8, 1]) {
    const e = zipEdges(Z, p);
    assert.equal(e.gap.length, N + 1);
    assert.equal(e.gap[0], 0);
    assert.equal(e.ey[0], e.ys);
    for (let i = 1; i <= N; i++) {
      assert.ok(e.gap[i] >= e.gap[i - 1] - 1e-9, "widens going up");
      assert.ok(e.ey[i] < e.ey[i - 1], "samples go up");
      assert.ok(e.gap[i] <= Z.G + 1e-9);
    }
    assert.ok(e.ey[N] < 0, "the edge runs past the top of the flap");
  }
});

test("shut is a notch, open is the whole doorway", () => {
  const shut = zipEdges(Z, 0), open = zipEdges(Z, 1);
  assert.ok(shut.ys < Z.H * 0.15 && shut.gap[N] < Z.W * 0.05);
  assert.ok(open.ys > Z.H * 0.85);
  // a little above the slider the doorway is already at its full width
  const i = open.ey.findIndex((y) => y < Z.H * 0.6);
  assert.ok(Z.G - open.gap[i] < 8);
  assert.ok(Z.G - open.gap[N] < 0.5 && Math.abs(open.sl[N]) < 0.01); // and by the top the canvas hangs straight
  assert.equal(zipEdges(Z, 2).ys, open.ys); // the pull is clamped
});

test("the clip polygon walks the opening and closes round the flap", () => {
  const c = flapClip(Z, zipEdges(Z, 0.4));
  assert.match(c, /^polygon\(-12px -24px,/);
  assert.match(c, /,-12px 632\.0px\)$/);
  assert.equal(c.split(",").length, 2 * N + 5); // one corner, N left, the slider, N right, three corners
  assert.doesNotMatch(c, /NaN/);
});

test("edge paths mirror each other and report their true length", () => {
  const e = zipEdges(Z, 0.6), l = edgePath(Z, e, -1, 4), r = edgePath(Z, e, 1, 4);
  assert.ok(Math.abs(l.len - r.len) < 1e-6);
  assert.ok(l.len > e.ys); // longer than the straight drop: it bends
  const xs = (d: string) => d.slice(1).split("L").map((p) => Number(p.split(" ")[0]));
  const lx = xs(l.d), rx = xs(r.d);
  lx.forEach((x, i) => assert.ok(Math.abs(x + rx[i] - 2 * Z.cx) < 0.11));
  assert.match(seamTail(Z, e, 1, 3), /^L483\.0 [\d.]+L483\.0 632\.0$/);
});

test("teeth keep their place on the tape as the slider moves", () => {
  const th = 3.9, tp = Z.tp;
  for (const side of [-1, 1] as const) for (const tau0 of [0, 13.7, -220.4, 512]) {
    const off = toothOffset(tau0, th, tp, side);
    assert.ok(off >= 0 && off < tp);
    // the first dash starts at arc -off (mod tp); its centre must sit on a tape position of this side
    const centre = tau0 - off + th / 2 - (side > 0 ? tp / 2 : 0);
    const r = ((centre % tp) + tp) % tp;
    assert.ok(Math.min(r, tp - r) < 1e-6, `side ${side} tau0 ${tau0}`);
  }
  // an open edge and the shut seam agree at the slider: the chain is continuous through it
  const e = zipEdges(Z, 0.5), { len } = edgePath(Z, e, -1, 0);
  const open = toothOffset(e.ys - len, th, tp, -1), shut = toothOffset(e.ys, th, tp, -1);
  const atSlider = ((len + open - shut) % tp + tp) % tp;
  assert.ok(Math.min(atSlider, tp - atSlider) < 1e-6);
});

test("a released pull runs open, shut, coasts or stays", () => {
  assert.equal(settle(0.6, 0.2, 0), 1);
  assert.equal(settle(0.35, 0.2, 1.5), 1);
  assert.equal(settle(0.4, 0.8, 0), 0);
  assert.equal(settle(0.02, 0.02, 0), 0);
  assert.equal(settle(0.6, 0.9, -1.5), 0);
  assert.equal(settle(0.3, 0.2, 0.2), null);
  const coast = settle(0.3, 0.2, 0.8);
  assert.ok(coast !== null && coast > 0.3 && coast < 0.55);
});

test("the pull tab swings back to rest", () => {
  let a = 0.8, v = 0;
  for (let i = 0; i < 600; i++) [a, v] = swing(a, v, 0, 1 / 120);
  assert.ok(Math.abs(a) < 1e-3 && Math.abs(v) < 1e-2);
});

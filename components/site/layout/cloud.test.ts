import { test } from "node:test";
import assert from "node:assert/strict";
import { rest, step, type Box } from "./cloud.ts";

const gap = (bs: ReturnType<typeof rest>) => Math.min(...bs.flatMap((a, i) => bs.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));

test("the buttons never overlap, at desktop or phone size, over a minute of orbiting", () => {
  for (const box of [{ w: 1100, h: 320, size: 80 }, { w: 342, h: 360, size: 72 }, { w: 300, h: 300, size: 72 }] as Box[]) {
    const bs = rest(box);
    assert.ok(gap(bs) > box.size, `still arrangement is clear at ${box.w}`);
    let worst = Infinity;
    for (let f = 0; f < 3600; f++) { step(bs, f / 60, 1 / 60, box, null); worst = Math.min(worst, gap(bs)); }
    assert.ok(worst > box.size * 0.9, `closest approach ${worst.toFixed(1)} at ${box.w}`);
  }
});

test("a pointer draws a button toward it and the spring brings it home; bodies stay in the box", () => {
  const box = { w: 600, h: 320, size: 80 }, bs = rest(box), b0 = { ...bs[0] };
  const p: [number, number] = [b0.x + 100, b0.y];
  for (let f = 0; f < 60; f++) step(bs, 0, 1 / 60, box, p);
  assert.ok(bs[0].x - b0.x > 20, `was pulled ${(bs[0].x - b0.x).toFixed(1)}`);
  for (let f = 0; f < 600; f++) step(bs, 0, 1 / 60, box, null);
  assert.ok(Math.hypot(bs[0].x - b0.x, bs[0].y - b0.y) < 3, "came home");
  for (const b of bs) assert.ok(b.x >= 40 && b.x <= 560 && b.y >= 40 && b.y <= 280);
});

// the hero: a square figure with the photo centred, at desktop, phone and the narrowest phone sizes
const ORBITS: Box[] = [
  { w: 400, h: 400, size: 68, hole: { x: 200, y: 200, r: 112 } },
  { w: 340, h: 340, size: 57.8, hole: { x: 170, y: 170, r: 95.2 } },
  { w: 256, h: 256, size: 50, hole: { x: 128, y: 128, r: 71.7 } },
];
const offFace = (bs: ReturnType<typeof rest>, box: Box) => Math.min(...bs.map((b) => Math.hypot(b.x - box.hole!.x, b.y - box.hole!.y) - box.hole!.r - box.size / 2));
const inBox = (bs: ReturnType<typeof rest>, box: Box) => bs.every((b) => b.x >= box.size / 2 - 1e-9 && b.x <= box.w - box.size / 2 + 1e-9 && b.y >= box.size / 2 - 1e-9 && b.y <= box.h - box.size / 2 + 1e-9);

test("around a photo, no button ever covers it, leaves the box, or touches another", () => {
  for (const box of ORBITS) {
    const bs = rest(box);
    assert.ok(offFace(bs, box) >= 2 - 1e-9, `still arrangement clears the photo at ${box.w}`);
    assert.ok(inBox(bs, box) && gap(bs) > box.size, `still arrangement fits at ${box.w}`);
    let face = Infinity, worst = Infinity;
    for (let f = 0; f < 3600; f++) {
      step(bs, f / 60, 1 / 60, box, null);
      face = Math.min(face, offFace(bs, box)); worst = Math.min(worst, gap(bs));
      assert.ok(inBox(bs, box), `in the box at ${box.w}, frame ${f}`);
    }
    assert.ok(face >= 2 - 1e-6, `closest to the photo ${face.toFixed(2)} at ${box.w}`);
    assert.ok(worst > box.size * 0.9, `closest approach ${worst.toFixed(1)} at ${box.w}`);
  }
});

test("a pointer can lean a button toward the photo but never onto it", () => {
  for (const box of ORBITS) {
    const bs = rest(box), h = box.hole!;
    // just outside the rim, beside button 0: the strongest inward pull the page can make
    const a = Math.atan2(bs[0].y - h.y, bs[0].x - h.x), p: [number, number] = [h.x + Math.cos(a) * (h.r + 1), h.y + Math.sin(a) * (h.r + 1)];
    for (let f = 0; f < 600; f++) step(bs, f / 60, 1 / 60, box, p);
    assert.ok(offFace(bs, box) >= 2 - 1e-6, `held off the face at ${box.w}`);
    assert.ok(inBox(bs, box));
    for (let f = 600; f < 1800; f++) step(bs, f / 60, 1 / 60, box, null);
    assert.ok(gap(bs) > box.size, `settled apart at ${box.w}`);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { SMEAR, look, smearStep, trail, type Wet } from "./smear.ts";

const FS = 100;
const row = (): Wet[] => [0, 1, 2, 3, 4].map((i) => ({ cx: i * 60, cy: 0, sx: 0, sy: 0 }));

test("a stroke through a letter carries it along the stroke; far letters are untouched", () => {
  const ws = row();
  smearStep(ws, { x: 130, y: 0 }, [20, 0], 1 / 60, FS);
  assert.ok(ws[2].sx > 5, `smear ${ws[2].sx}`);
  assert.equal(ws[2].sy, 0);
  assert.equal(ws[0].sx, 0);
});

test("a smear never grows past its cap", () => {
  const ws = row();
  for (let i = 0; i < 40; i++) smearStep(ws, { x: 120 + i, y: 0 }, [400, 0], 1 / 60, FS);
  for (const w of ws) assert.ok(Math.hypot(w.sx, w.sy) <= SMEAR.max * FS + 1e-6);
});

test("the liquid heals back to rest within a few seconds once the pointer is gone", () => {
  const ws = row();
  smearStep(ws, { x: 120, y: 0 }, [60, 30], 1 / 60, FS);
  let most = Infinity, t = 0;
  while (most > 0.5 && t < 20) { most = smearStep(ws, null, [0, 0], 1 / 60, FS); t += 1 / 60; }
  assert.ok(t < 6, `healed after ${t.toFixed(2)}s`);
});

test("viscosity drags a letter's neighbours on its line, not the next line", () => {
  const ws: Wet[] = [{ cx: 0, cy: 0, sx: 0, sy: 0 }, { cx: 60, cy: 0, sx: 40, sy: 0 }, { cx: 120, cy: 120, sx: 0, sy: 0 }];
  smearStep(ws, null, [0, 0], 1 / 30, FS);
  assert.ok(ws[0].sx > 0);
  assert.equal(ws[2].sx, 0);
});

test("the look carries the glyph part of the way and saturates", () => {
  const l = look(100, 0, FS);
  assert.equal(l.gx, 60);
  assert.equal(l.a, 0);
  assert.equal(l.m, 1);
  assert.equal(l.wet, 1);
  assert.equal(look(0, 0, FS).m, 0);
});

test("the trail strings copies back toward the rest place, and is empty for a tiny smear", () => {
  assert.equal(trail(1, 0, FS, "1, 2, 3", "4, 5, 6"), "");
  const t = (trail(40, 0, FS, "1, 2, 3", "4, 5, 6").match(/rgba/g) ?? []).length;
  assert.ok(t >= 5);
  assert.match(trail(40, 0, FS, "1, 2, 3", "4, 5, 6"), /^-4\.4px 0\.0px/);
  assert.match(trail(40, 0, FS, "1, 2, 3", "4, 5, 6"), /-40\.0px 0\.0px [\d.]+px rgba\(4, 5, 6/);
});

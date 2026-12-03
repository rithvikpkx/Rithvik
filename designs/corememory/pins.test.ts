import { test } from "node:test";
import assert from "node:assert/strict";
import { LEAN, NPIN, NVEC, PCOL, REST, SPAN, lean, makePins, packPins, sampler, settle, stepPins, tonePins, unpack, wave } from "./pins.ts";

const ramp = (u: number) => u; // a photo that brightens left to right

test("the grid fits the shader's array and the disc", () => {
  assert.equal(NVEC, 136); // meta.ts: #define NV 136
  assert.equal(PCOL, 31);
  const p = makePins(ramp);
  let live = 0;
  for (let k = 0; k < NPIN; k++) live += p.live[k];
  assert.ok(live > 700 && live < NPIN, `${live} pins on the disc`);
  assert.equal(p.live[0], 0); // a corner is off the round photo
  assert.equal(p.ht[0], 0);
});

test("heights follow brightness, stretched to the photo's own range", () => {
  const p = makePins(ramp), row = 17 * PCOL;
  assert.ok(p.ht[row + 28] > p.ht[row + 15] && p.ht[row + 15] > p.ht[row + 2]);
  let lo = 1, hi = 0;
  for (let k = 0; k < NPIN; k++) if (p.live[k]) { lo = Math.min(lo, p.ht[k]); hi = Math.max(hi, p.ht[k]); }
  assert.ok(lo >= 0.06 && lo < 0.2 && hi > 0.9 && hi <= 1);
  const flat = makePins(() => 0.5); // no range: nothing blows up
  assert.ok(Number.isFinite(flat.ht[row + 15]));
});

test("a press spreads as a wave, settles on the photo's heights, and a release drops every pin", () => {
  const p = makePins(ramp), near = 17 * PCOL + 15, far = 17 * PCOL + 29;
  wave(p, 1000, SPAN / 2, SPAN / 2);
  assert.ok(p.due[far] > p.due[near]);
  stepPins(p, 1010, 0.016, true, null);
  assert.ok(p.goal[near] > 0 && p.goal[far] === 0, "the wave has reached the centre only");
  let t = 1010, moving = true, steps = 0;
  while (moving && steps++ < 2000) { t += 16; moving = stepPins(p, t, 0.016, true, null); }
  assert.ok(!moving && steps < 400, "comes to rest");
  for (let k = 0; k < NPIN; k++) assert.ok(Math.abs(p.h[k] - p.ht[k]) < 1e-6);
  wave(p, t, 0, 0); moving = true; steps = 0;
  while (moving && steps++ < 2000) { t += 16; moving = stepPins(p, t, 0.016, false, null); }
  for (let k = 0; k < NPIN; k++) assert.equal(p.h[k], 0);
});

test("a fingertip pushes pins in and they creep back", () => {
  const p = makePins(() => 1), k = 17 * PCOL + 15;
  settle(p, true);
  const full = p.h[k];
  let t = 0;
  for (let i = 0; i < 60; i++) { t += 16; stepPins(p, t, 0.016, true, { x: p.x[k], y: p.y[k] }); }
  assert.ok(p.h[k] < full * 0.2, "pushed in");
  let moving = true, steps = 0;
  while (moving && steps++ < 2000) { t += 16; moving = stepPins(p, t, 0.016, true, null); }
  assert.ok(!moving && Math.abs(p.h[k] - full) < 1e-6, "back up");
});

test("tones are brighter for tall pins and toward the lamp; the lean is bounded", () => {
  const p = makePins(ramp), row = 17 * PCOL;
  settle(p, true);
  tonePins(p, REST.x, REST.y);
  assert.ok(p.tone[row + 27] > p.tone[row + 3]);
  for (let k = 0; k < NPIN; k++) assert.ok(p.tone[k] >= 0 && p.tone[k] <= 1);
  assert.deepEqual(lean(SPAN / 2, SPAN / 2), [0, 0]);
  const [vx, vy] = lean(-500, 900);
  assert.equal(vx, LEAN); assert.equal(vy, -LEAN);
});

test("packing is exact in a float and reads back as the shader reads it", () => {
  const p = makePins(ramp);
  settle(p, true); tonePins(p, REST.x, REST.y);
  const buf = new Float32Array(NVEC * 4);
  packPins(p, buf);
  for (const f of buf) assert.ok(Number.isInteger(f) && f < 2 ** 24);
  for (const k of [0, 1, 17 * PCOL + 15, 17 * PCOL + 16, NPIN - 1]) {
    const u = unpack(buf, k);
    assert.ok(Math.abs(u.h - p.h[k]) <= 0.5 / 63 + 1e-6 && Math.abs(u.tone - p.tone[k]) <= 0.5 / 63 + 1e-6);
  }
});

test("sampler reads luminance from RGBA", () => {
  const px = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
  const s = sampler(px, 2);
  assert.ok(Math.abs(s(0.1, 0.1) - 1) < 1e-6); assert.equal(s(0.9, 0.1), 0);
  assert.ok(Math.abs(s(0.1, 0.9) - 0.2126) < 1e-6 && Math.abs(s(0.9, 0.9) - 0.7152) < 1e-6);
});

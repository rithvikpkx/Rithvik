import { test } from "node:test";
import assert from "node:assert/strict";
import { REST_ANGLE, axisDeg, centreOrder, contactStops, hex, iso, isoStops, isoTable, loadStep, orderFor, ramp, readout, turnTo } from "./optics.ts";

test("order 0 is black (crossed polarisers pass nothing)", () => {
  assert.deepEqual(iso(0), [0, 0, 0]);
});

test("the first orders run grey, white, straw, then the red-violet tint of passage", () => {
  const [r, g, b] = iso(0.5);
  assert.ok(r > 230 && g > 230 && b > 220, "half an order is near white");
  const s = iso(0.7);
  assert.ok(s[0] > s[2] + 60, "straw-yellow: more red than blue");
  const t = iso(1);
  assert.ok(t[2] > t[1] + 80, "the tint of passage leans violet");
  assert.match(hex(iso(1)), /^#[0-9a-f]{6}$/);
});

test("stops and ramps cover 0..100% with the requested count", () => {
  assert.equal(isoStops(0, 4, 8).split("%,").length, 9);
  assert.ok(ramp("180deg").startsWith("linear-gradient(180deg,rgb(0,0,0) 0.0%"));
  assert.ok(ramp().endsWith("100.0%)"));
  const c = contactStops(3, 0.5, 4).split("%,");
  assert.equal(c.length, 5);
  assert.ok(c[4].startsWith(`rgb(${iso(0.5).join(",")})`), "the far end is the rim order");
});

test("the portrait table maps luminance onto as many entries as asked, black first", () => {
  const t = isoTable(3, 16);
  for (const ch of [t.r, t.g, t.b]) {
    const v = ch.split(" ").map(Number);
    assert.equal(v.length, 16);
    assert.equal(v[0], 0);
    assert.ok(v.every((x) => x >= 0 && x <= 1));
  }
});

test("sections step up the calibration strip", () => {
  assert.equal(orderFor(0, 6), 0.5);
  assert.equal(orderFor(5, 6), 3.5);
  assert.ok(orderFor(2, 6) < orderFor(3, 6));
  assert.equal(orderFor(9, 6), 3.5);
});

test("the jaws take the shorter way round, modulo half a turn", () => {
  const a = turnTo(0, Math.PI - 0.1, 10); // a long way one way is a short way the other
  assert.ok(Math.abs(a - -0.1) < 1e-6);
  assert.ok(Math.abs(turnTo(0.2, 0.2, 0.5) - 0.2) < 1e-12);
  const half = turnTo(0, 1, 0.1);
  assert.ok(half > 0 && half < 1);
});

test("the load spring overshoots a press and settles on it", () => {
  let p = 1, v = 0, peak = 0;
  for (let i = 0; i < 600; i++) { [p, v] = loadStep(p, v, 2, 1 / 120); peak = Math.max(peak, p); }
  assert.ok(peak > 2, "a little overshoot");
  assert.ok(Math.abs(p - 2) < 1e-3);
});

test("readout: centre order 4PK/π, load, and a 0..179 axis", () => {
  assert.ok(Math.abs(centreOrder(1) - 2.037) < 0.001);
  assert.equal(axisDeg(Math.PI), 0);
  assert.equal(axisDeg(-Math.PI / 2), 90);
  assert.equal(readout(1, REST_ANGLE), "N₀ 2.04  ·  LOAD 1.00 kN  ·  112°");
});

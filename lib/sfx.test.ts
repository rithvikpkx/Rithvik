import test from "node:test";
import assert from "node:assert/strict";
import { MASTER, SOUNDS, sfxGain } from "./sfx.ts";

test("sfxGain: silent while the visitor talks or the session rests, halved while RAG speaks", () => {
  assert.equal(sfxGain(1, { mic: 0, out: 0 }), 1);
  assert.equal(sfxGain(1, { mic: 0.13, out: 0 }), 0);
  assert.equal(sfxGain(1, { mic: 0.12, out: 0 }), 1); // at the threshold is not talking
  assert.equal(sfxGain(1, { mic: 0, out: 0.05 }), 0.5);
  assert.equal(sfxGain(1, { mic: 0.5, out: 0.5 }), 0);
  assert.equal(sfxGain(0.4, { mic: 0, out: 0, resting: true }), 0);
});

test("SOUNDS: short, quiet, audible-range", () => {
  assert.ok(MASTER <= 0.15);
  for (const [name, s] of Object.entries(SOUNDS)) {
    assert.ok(s.gain > 0 && s.gain <= 1, name);
    assert.ok(s.attackMs + s.decayMs + (s.then?.afterMs ?? 0) <= 500, `${name} is too long`);
    for (const f of [...s.freq, s.then?.freq ?? 440]) assert.ok(f >= 100 && f <= 8000, name);
    assert.ok(s.noise || s.wave, `${name} needs a source`);
  }
});

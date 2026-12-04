import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOB_FS, MATERIALS, blobOf, ribbon, sheetIndex, spring, swatch } from "./voice-blob.ts";
import { VOICES } from "./voice.ts";

test("every voice has a blob in range, and neighbours never share a material", () => {
  VOICES.forEach((v, i) => {
    const b = blobOf(v.id);
    assert.ok(b.mat >= 0 && b.mat < MATERIALS.length && b.hue >= 0 && b.hue < 1 && b.lobes >= 2 && b.lobes <= 5 && b.calm >= 0.35 && b.calm <= 0.65, v.id);
    if (i > 0) assert.notEqual(b.mat, blobOf(VOICES[i - 1].id).mat, v.id);
  });
  for (let m = 0; m < MATERIALS.length; m++) assert.ok(VOICES.some((v) => blobOf(v.id).mat === m), MATERIALS[m]);
  assert.deepEqual(blobOf("nope"), blobOf(VOICES[0].id));
});

test("sheet indices follow the voice list", () => {
  assert.equal(sheetIndex(VOICES[5].id), 5);
  assert.equal(sheetIndex("nope"), 0);
});

test("swatches are radial gradients for every voice", () => {
  for (const v of VOICES) assert.match(swatch(v.id), /^radial-gradient\(circle at 34% 28%, \S/);
});

test("the spring settles on its target", () => {
  const s = { x: 0, v: 0 };
  for (let i = 0; i < 400; i++) spring(s, 1, 0.03, 0.88);
  assert.ok(Math.abs(s.x - 1) < 1e-3);
});

test("the shader is GLSL ES 3 with the uniforms the renderer sets", () => {
  assert.ok(BLOB_FS.startsWith("#version 300 es"));
  for (const u of ["uRes", "uT", "uN", "uCols", "uCell", "uBlob", "uTop", "uA[36]", "uB[36]", "uC[36]"]) assert.ok(BLOB_FS.includes(u), u);
});

test("ribbon spans the width, clamps values and closes on the midline", () => {
  const d = ribbon([0, 0.5, 2, -1], -1, 100, 40, 30);
  assert.match(d, /^M0 40L0 39/);
  assert.ok(d.endsWith("L100 40Z"));
  assert.ok(d.includes(" 9")); // 2 clamps to 1: 40 - (1 + 30)
});

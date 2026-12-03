import { test } from "node:test";
import assert from "node:assert/strict";
import { addr, bitOf, bits, board, byteOf, cellAt, encode, flip, glyph, layout, memUniform, word, BYTES, COLS, ROWS } from "./plane.ts";

test("the name is stored as upper-case ASCII, two bytes a row, NUL-padded", () => {
  const m = encode("Rithvik Praveen Kumar");
  assert.equal(m.length, BYTES);
  assert.equal(Array.from(m, glyph).join(""), "RITHVIK PRAVEEN KUMAR·");
  assert.equal(m[21], 0);
  assert.equal(encode("é")[0], 63); // unprintable: "?"
  assert.equal(encode("x".repeat(40)).length, BYTES);
  assert.deepEqual(memUniform(m).slice(0, 2), [82, 73]);
});

test("a core is one bit, most significant on the left; a flip rewrites its byte", () => {
  const m = encode("R"); // 0101 0010
  assert.deepEqual(Array.from({ length: 8 }, (_, c) => bitOf(m, 0, c)), [0, 1, 0, 1, 0, 0, 1, 0]);
  assert.equal(byteOf(3, 7), 6);
  assert.equal(byteOf(3, 8), 7);
  assert.equal(flip(m, 0, 7), 0); // R -> S
  assert.equal(glyph(m[0]), "S");
  assert.equal(flip(m, 0, 7), 1);
  assert.equal(glyph(m[0]), "R");
});

test("the read-out prints bits, hex and glyph", () => {
  assert.equal(bits(5), "00000101");
  assert.equal(word(82), "0101 0010 · 0x52 · 'R'");
  assert.equal(word(32), "0010 0000 · 0x20 · SP");
  assert.equal(word(0), "0000 0000 · 0x00 · NUL");
  assert.equal(addr(0), "0x0010");
  assert.equal(addr(5), "0x0060");
});

test("wide: the plane sits right of the copy, inside the hero, with the portrait over its lower rows", () => {
  const photo = { cx: 1098, cy: 474, r: 112 };
  const p = layout({ w: 1440, h: 900, head: 64, copyRight: 600, photo, figure: { left: 898, top: 274, right: 1298, bottom: 674 }, tall: false });
  const b = board(p);
  assert.ok(b.left >= 636 - 1e-6 && b.right <= 1416 + 1e-6);
  assert.ok(b.top >= 84 - 1e-6 && b.bottom <= 824 + 1e-6);
  assert.ok(p.pitch > 30 && p.pitch <= 52);
  const c = cellAt(p, photo.cx, photo.cy);
  assert.ok(c && c.row >= ROWS / 2, "the portrait covers the lower half");
  assert.ok(p.lens >= 38 && p.lens <= 96);
});

test("wide: an over-long copy measurement cannot squeeze the plane past the portrait's box", () => {
  const p = layout({ w: 1440, h: 900, head: 64, copyRight: 5000, photo: { cx: 1098, cy: 474, r: 112 }, figure: { left: 898, top: 274, right: 1298, bottom: 674 }, tall: false });
  assert.ok(Math.abs(board(p).left - 898) < 1e-6 && p.pitch > 25);
});

test("tall: the plane is centred under the portrait", () => {
  const p = layout({ w: 390, h: 1100, head: 64, copyRight: 374, photo: { cx: 195, cy: 560, r: 95 }, figure: { left: 25, top: 390, right: 365, bottom: 730 }, tall: true });
  const b = board(p);
  assert.ok(Math.abs(b.left - (390 - b.right)) < 1e-6);
  assert.equal(b.top, 758);
  assert.ok(b.right - b.left <= 358 + 1e-6);
});

test("cellAt maps a point to its core, null off the grid", () => {
  const p = { x: 100, y: 50, pitch: 20, lens: 52 };
  assert.deepEqual(cellAt(p, 100, 50), { row: 0, col: 0 });
  assert.deepEqual(cellAt(p, 100 + 20 * COLS - 1, 50 + 20 * ROWS - 1), { row: ROWS - 1, col: COLS - 1 });
  assert.equal(cellAt(p, 99, 60), null);
  assert.equal(cellAt(p, 110, 50 + 20 * ROWS), null);
});

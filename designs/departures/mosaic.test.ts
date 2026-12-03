import { test } from "node:test";
import assert from "node:assert/strict";
import { PIXEL } from "../../components/site/layout/purdue-grid.ts";
import { COLS, ROWS, mosaic } from "./mosaic.ts";

test("one tile per sampled cell, in the right layer, nothing invented", () => {
  const rows = mosaic();
  assert.equal(rows.length, ROWS);
  for (const k of ["o", "r", "f"] as const) {
    const tiles = rows.reduce((n, r) => n + (r[k].match(/M/g)?.length ?? 0), 0);
    const cells = PIXEL.join("").split("").filter((c) => c === k).length;
    assert.equal(tiles, cells, k);
  }
  assert.ok(COLS > ROWS, "the P is wider than tall");
});

test("tiles stay inside their cells", () => {
  const [row] = mosaic(["of"]);
  assert.match(row.o, /^M0\.07 0\.07h0\.86/);
  assert.match(row.f, /^M1\.07 0\.07h0\.86/);
  assert.equal(row.r, "");
});

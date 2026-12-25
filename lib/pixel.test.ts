import assert from "node:assert/strict";
import test from "node:test";
import { answerGrid, checkGrid, columns, edges, HOME, MAP_COLS, MAP_ROWS, mapCell, mapGrid, markCells, MARK_SIZE, merge, rowUnit, sigilCells, TONE, trail, waffle } from "./pixel.ts";

const count = (s: string, c: string) => s.split(c).length - 1;

test("edges fill the width exactly with near-equal squares", () => {
  const e = edges(84, 32, 1437, 2);
  assert.equal(e.x[84] - e.gap, 1437);
  const w = e.x.slice(1).map((x, i) => x - e.x[i]);
  assert.ok(Math.max(...w) - Math.min(...w) <= 1);
});

test("merge and rowUnit", () => {
  assert.deepEqual(merge([1, 2, 3, 4, 5], 2), [3, 7, 5]);
  assert.equal(rowUnit(5, 32, true), 1 / 6);
  assert.equal(rowUnit(64, 32, true), 2);
  assert.equal(rowUnit(0, 32, true), 1);
});

test("columns: lime now, brighter where ahead, ghost where behind, empty data is an empty grid", () => {
  const p = columns({ now: [2, 1, 1], prev: [1, 2, 0], rows: 2, width: 3 });
  assert.equal(p.cells, TONE.high + TONE.faint + TONE.empty + TONE.mid + TONE.mid + TONE.lime);
  assert.equal(p.top, 2);
  assert.equal(columns({ now: [], rows: 2, width: 3 }).cells, "000000");
  assert.equal(count(columns({ now: [0, 0], rows: 4, width: 4 }).cells, TONE.empty), 16);
  const wide = columns({ now: [1, 2], rows: 4, width: 9, tips: [["1", "a"], ["2", "b"]] });
  assert.equal(wide.cols, 8);
  assert.deepEqual([wide.tips![3][1], wide.tips![4][1]], ["a", "b"]);
});

test("checkGrid places checks by time, keeps failures visible and leaves missing slots empty", () => {
  const end = Date.UTC(2026, 10, 9, 18), m = 60_000;
  const g = checkGrid([
    { t: end - 24 * 60 * m - m, ok: true, ms: 100 }, // too old
    { t: end - 30 * m, ok: false, ms: null }, { t: end - 34 * m, ok: true, ms: 100 }, // same slot
    { t: new Date(end - m).toISOString(), ok: true, ms: 120 },
  ], end, 24, () => "x");
  assert.equal(g.rows, 12);
  assert.equal(count(g.cells, TONE.orange), 1);
  assert.equal(count(g.cells, TONE.lime), 1);
  assert.equal(g.cells.at(-1), TONE.lime);
  assert.equal(count(g.cells, TONE.empty), 286);
  assert.equal(count(checkGrid([], end, 24, () => "x").cells, TONE.empty), 288);
});

test("waffle: one square per percent", () => {
  const w = waffle([{ label: "a", pct: 0.34 }, { label: "b", pct: 0.66 }]);
  assert.equal(count(w.cells, TONE.white), 34);
  assert.equal(count(w.cells, TONE.high), 66);
  assert.equal(count(waffle([]).cells, TONE.empty), 100);
});

test("answerGrid: failures orange, cached dark, short last row left blank", () => {
  const g = answerGrid([{ total: 900, cached: false, err: false }, { total: 200, cached: true, err: false }, { total: null, cached: false, err: true }], 2);
  assert.equal(g.cells, TONE.low + TONE.faint + TONE.orange + ".");
});

test("map: known cities land on land, the Pacific wraps, places keep one square each", () => {
  const plain = mapGrid([], false).cells;
  for (const [lat, lng] of [[40.4, -95], [20.6, 79], [51, 10], [-25, 134], [-10, -52], [5, 20]]) {
    const [c, r] = mapCell(lat, lng);
    assert.equal(plain[r * MAP_COLS + c], TONE.land, `${lat},${lng}`);
  }
  for (const [lat, lng] of [[-90, 0], [90, 180], [-17, -179], [0, 179.9]]) { const [c, r] = mapCell(lat, lng); assert.ok(c >= 0 && c < MAP_COLS && r >= 0 && r < MAP_ROWS); }
  const g = mapGrid([{ lat: 37.77, lng: -122.42, value: 3, label: "San Francisco", today: true }, { lat: 37.5, lng: -122.1, value: 1, label: "Fremont" }, { lat: 51.5, lng: -0.1, value: 1, label: "London" }]);
  assert.deepEqual([count(g.cells, TONE.lime), count(g.cells, TONE.teal), count(g.cells, TONE.white)], [1, 1, 1]);
  assert.equal(count(mapGrid([{ lat: 51.5, lng: -0.1, value: 1, label: "London" }], false, true).cells, TONE.teal), 4);
  assert.ok(Object.values(g.tips!).some(([l, n]) => l === "San Francisco + Fremont" && n === "4 people"));
});

test("trail steps one square at a time and arrives", () => {
  const to = mapCell(...HOME);
  for (const from of [mapCell(-33.9, 151.2), mapCell(41.9, -87.6), mapCell(...HOME), [to[0], 0] as [number, number]]) {
    const t = trail(from, to);
    assert.deepEqual(t.at(-1), to);
    for (let i = 1; i < t.length; i++) assert.equal(Math.abs(t[i][0] - t[i - 1][0]) + Math.abs(t[i][1] - t[i - 1][1]), 1);
  }
});

test("sigils mirror; the mark has one lit head", () => {
  const s = sigilCells(0x9e3779b9, true);
  for (let r = 0; r < 5; r++) assert.equal(s[r * 5], s[r * 5 + 4]);
  assert.equal(markCells(0.3).length, MARK_SIZE ** 2);
  assert.ok(count(markCells(0.3), TONE.lime) > 5 && count(markCells(null), TONE.lime) === 0);
});

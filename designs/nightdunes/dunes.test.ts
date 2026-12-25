import { test } from "node:test";
import assert from "node:assert/strict";
import { CAM_MAX, CREST, DEPTH, STAGE, VIEW_MAX, buildBand, buildLand, buildTufts, camFor, crest, heroSink, restSinks, ridge, rng, shape, sinksAt, sstep, stroke, walkStep } from "./dunes.ts";

test("rng is deterministic and stays in [0, 1)", () => {
  const a = rng(7), b = rng(7);
  for (let i = 0; i < 200; i++) { const v = a(); assert.equal(v, b()); assert.ok(v >= 0 && v < 1); }
  assert.notEqual(rng(1)(), rng(2)());
});

test("a dune's cross-section peaks at its crest and is flat at its feet", () => {
  assert.equal(shape(-1, 0.2), 0);
  assert.equal(shape(1, 0.2), 0);
  assert.ok(Math.abs(shape(0.2, 0.2) - 1) < 1e-9);
  assert.ok(shape(0.6, 0.2) < shape(-0.2, 0.2)); // the lee side falls faster than the windward side
});

test("the ridge is the highest dune at x, and flat ground where none reaches", () => {
  const dunes = [{ c: 100, w: 100, h: 50, as: 0, base: 900 }, { c: 150, w: 100, h: 120, as: 0, base: 900 }];
  assert.ok(Math.abs(ridge(dunes, 150) - 780) < 1e-6);
  assert.ok(ridge(dunes, 100) < 850 + 1e-6);
  assert.equal(ridge(dunes, 900, 985), 985);
});

test("stroke writes a smooth path through its points and nothing for a lone point", () => {
  assert.equal(stroke([1, 2]), "");
  assert.equal(stroke([0, 0, 10, 10]), "M0 0L10 10");
  const d = stroke([0, 0, 10, 0, 20, 10, 30, 10]);
  assert.match(d, /^M0 0Q10 0 15 5T25 10L30 10$/);
});

test("the land is the same on every build, covers the walk, and stays in its bands", () => {
  const a = buildLand(), b = buildLand();
  assert.deepEqual(a.near.art, b.near.art);
  for (const k of ["far", "mid", "near"] as const) {
    const band = a[k];
    assert.ok(band.len >= CAM_MAX * DEPTH[k] + VIEW_MAX);
    assert.equal(band.dunes.length, band.art.length);
    const tallest = Math.max(...band.dunes.map((d) => STAGE - (d.base - d.h)));
    assert.ok(tallest <= CREST[k], `${k} crest ${tallest} is inside the band`);
    assert.ok(band.dunes.some((d) => d.c > band.len - 800), `${k} reaches its far end`);
    for (const p of band.art) { assert.ok(p.fill.endsWith("Z")); assert.doesNotMatch(p.fill + p.bold + p.fine, /NaN|Infinity/); }
  }
  // the walker always has ground: no gap in the near ridge along the whole walk
  for (let x = 0; x <= a.near.len; x += 40) assert.ok(ridge(a.near.dunes, x) < 985, `ground at ${x}`);
});

test("a band's markup stays small", () => {
  const { far, mid, near } = buildLand();
  const size = [far, mid, near].reduce((s, b) => s + b.art.reduce((t, p) => t + p.fill.length + p.bold.length + p.fine.length, 0), 0);
  assert.ok(size < 90_000, `land paths are ${size} bytes`);
});

test("tufts and crests are well-formed", () => {
  const t = buildTufts();
  assert.ok(t.mounds.length >= 5 && t.blades.startsWith("M"));
  const c = crest(2);
  assert.deepEqual(c, crest(2));
  assert.notDeepEqual(c, crest(3));
  assert.doesNotMatch(c.ridge + c.slip + c.hatch, /NaN/);
});

test("the camera walks with the page and never past the drawing", () => {
  const len = buildBand({ len: CAM_MAX + VIEW_MAX, base: 985, rows: [], seed: 1, lw: 1, hatchGap: 0.1 }).len;
  assert.equal(camFor(0, 2000, len), 0);
  assert.equal(camFor(1, 2000, len), CAM_MAX);
  assert.equal(camFor(0.5, 2000, len), CAM_MAX / 2);
  assert.equal(camFor(1, len - 100, len), 100); // an ultra-wide viewport travels less
  assert.equal(camFor(1, len + 500, len), 0);
  assert.equal(camFor(2, 2000, len), CAM_MAX);
});

test("the land stands under the hero, rests low through the page and rises for the camp", () => {
  const rest = restSinks(0.72, 120), vh = 900, max = 8000;
  assert.ok(rest.far > CREST.far && rest.mid > CREST.mid); // both hidden at rest
  assert.ok(Math.abs((CREST.near - rest.near) * 0.72 - 120) < 1); // the ridge shows 120px of its tallest dune
  assert.deepEqual(sinksAt(0, max, vh, 0, rest), { far: 0, mid: 0, near: 0 });
  assert.deepEqual(sinksAt(4000, max, vh, 0, rest), rest);
  const end = sinksAt(max, max, vh, 0, rest);
  assert.ok(end.far === 0 && end.mid === 0 && end.near === 0);
  // a hero that needs room lowers every band, but never the ridge below its resting place
  const low = sinksAt(0, max, vh, 300, rest);
  assert.equal(low.mid, 300);
  assert.equal(low.near, rest.near);
  // a page too short to walk keeps the resting land at its end
  assert.deepEqual(sinksAt(1000, 1000, vh, 0, rest), rest);
});

test("heroSink is zero when the copy clears the cream band", () => {
  assert.equal(heroSink(400, 900, 0.72), 0);
  assert.ok(heroSink(700, 900, 0.72) > 0);
  assert.ok(Math.abs(heroSink(700, 900, 0.72) - (CREST.mid * 0.72 - 180) / 0.72) < 1e-9);
});

test("the walk cycle advances with ground covered and faces the way it moves", () => {
  assert.deepEqual(walkStep(0, 1, 0), [0, 1]);
  assert.deepEqual(walkStep(1, 1, -52), [2, -1]);
  assert.deepEqual(walkStep(1, -1, 26), [1.5, 1]);
  assert.equal(sstep(0, 1, 0.5), 0.5);
});

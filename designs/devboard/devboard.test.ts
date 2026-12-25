import { test } from "node:test";
import assert from "node:assert/strict";
import { NP, PART_X, PART_Y, busDown, busLeft, dogV, nearestRoute, padLit, pathD, pin, planBoard, plen, pulseMs, reversed, type BoardInput, type Pts } from "./routes.ts";
import { ARRIVE, FACT_Z, GRID, OCTAVES, Z_CHIP, Z_END, boardScroll, camera, chip, factAt, plane, progress, squeeze, sstep, vanish, zoom } from "./depth.ts";
import { REACH, aim, deal, piece, rng, scatter, target, wafer, weight, type Die } from "./pieces.ts";

const DESK: BoardInput = { w: 1440, h: 900, head: 64, gutter: 88, fig: { x: 900, y: 250, w: 400 }, nav: [520, 620, 720, 820, 920], wide: true };
const PHONE: BoardInput = { w: 390, h: 980, head: 64, gutter: 23, fig: { x: 39, y: 560, w: 312 }, nav: [], wide: false };

/** True when every segment of a route is horizontal, vertical or at 45 degrees. */
const routed = (p: Pts) => {
  for (let i = 2; i < p.length; i += 2) {
    const dx = Math.abs(p[i] - p[i - 2]), dy = Math.abs(p[i + 1] - p[i - 1]);
    if (dx > 1e-6 && dy > 1e-6 && Math.abs(dx - dy) > 1e-6) return false;
  }
  return true;
};
/** True when two segments properly cross (touching ends do not count). */
const cross = (a: number[], b: number[]) => {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(a[0], a[1], a[2], a[3], b[0], b[1]) * o(a[0], a[1], a[2], a[3], b[2], b[3]) < 0 && o(b[0], b[1], b[2], b[3], a[0], a[1]) * o(b[0], b[1], b[2], b[3], a[2], a[3]) < 0;
};
const segs = (p: Pts) => { const out: number[][] = []; for (let i = 2; i < p.length; i += 2) out.push([p[i - 2], p[i - 1], p[i], p[i + 1]]); return out; };

test("a dog-leg drops, jogs at 45 degrees and drops again; with no room it is one straight run", () => {
  const p = dogV(100, 0, 140, 200);
  assert.deepEqual(p, [100, 0, 100, 80, 140, 120, 140, 200]);
  assert.ok(routed(p));
  assert.deepEqual(dogV(0, 0, 300, 100), [0, 0, 300, 100]);
  assert.deepEqual(dogV(50, 0, 50, 90), [50, 0, 50, 90]);
});

test("a bus route chamfers every corner at 45 degrees and ends on its pin, whichever way it runs", () => {
  for (const [x0, x1] of [[200, 600], [600, 200]]) {
    const p = busDown(x0, 32, x1, 300, 100, 8);
    assert.equal(p.length, 12);
    assert.ok(routed(p));
    assert.deepEqual(p.slice(0, 2), [x0, 32]);
    assert.deepEqual(p.slice(-2), [x1, 300]);
  }
  assert.deepEqual(busDown(200, 32, 210, 300, 100, 8), dogV(200, 32, 210, 300), "nearly under the pad: a dog-leg");
});

test("a corner route climbs out of a part's foot into a left pin, or is refused when it cannot fit", () => {
  const p = busLeft(120, 850, 880, 700, 760, 480, 8)!;
  assert.ok(routed(p));
  assert.deepEqual(p.slice(0, 2), [120, 850]);
  assert.deepEqual(p.slice(-2), [760, 480]);
  assert.equal(busLeft(120, 850, 880, 100, 760, 480, 8), null, "the riser would be left of the part");
  assert.equal(busLeft(120, 850, 852, 700, 760, 480, 8), null, "the lane would cut through the part");
});

test("length, path data and reversal agree", () => {
  const p = [0, 0, 30, 0, 30, 40];
  assert.equal(plen(p), 70);
  assert.equal(pathD(p), "M0 0L30 0L30 40");
  assert.deepEqual(reversed(p), [30, 40, 30, 0, 0, 0]);
  assert.equal(plen(reversed(p)), 70);
});

test("a desktop hero routes every nav pad, three corner parts, the edge pair and the foot, all ending on the chip", () => {
  const b = planBoard(DESK);
  assert.equal(b.nav, 5);
  assert.equal(b.routes.length, 5 + 3 + 2 + 3);
  assert.equal(b.routes.filter((r) => r.kind === "pwr").length, 3);
  const reach = b.chip.s + b.chip.pl;
  for (const r of b.routes) {
    assert.ok(routed(r.pts), "orthogonal or 45 degrees");
    const [x, y] = r.pts.slice(-2);
    const onEdge = Math.abs(Math.abs(x - b.chip.cx) - reach) < 1e-6 || Math.abs(Math.abs(y - b.chip.cy) - reach) < 1e-6;
    assert.ok(onEdge, "ends at the tip of a pin");
  }
  // the nav routes start on the pads, on the header's centre line, and land on the middle top pins
  b.routes.slice(0, 5).forEach((r, j) => {
    assert.deepEqual(r.pts.slice(0, 2), [DESK.nav[j], 32]);
    assert.ok(Math.abs(r.pts[r.pts.length - 2] - (b.chip.cx + pin(b.chip, 1 + j))) < 1e-6);
  });
  assert.deepEqual(b.parts, { tp: [88 + PART_X.tp, 900 - PART_Y], led: [88 + PART_X.led, 900 - PART_Y], rst: [88 + PART_X.rst, 900 - PART_Y] });
});

test("no two routes cross, on a wide hero or a tight one", () => {
  for (const inp of [DESK, { ...DESK, w: 900, gutter: 54, fig: { x: 566, y: 300, w: 280 }, nav: [300, 370, 440, 510, 580] }, PHONE]) {
    const all = planBoard(inp).routes.map((r) => segs(r.pts));
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++)
      for (const a of all[i]) for (const c of all[j]) assert.ok(!cross(a, c), `routes ${i} and ${j} cross`);
  }
});

test("a stacked hero keeps only the edge pairs and the foot", () => {
  const b = planBoard(PHONE);
  assert.equal(b.nav, 0);
  assert.equal(b.parts, null);
  assert.equal(b.routes.length, 2 + 2 + 3);
  assert.equal(NP, 7);
});

test("a click finds the route nearest to it", () => {
  const b = planBoard(DESK);
  const last = b.routes.length - 1, p = b.routes[last].pts;
  assert.equal(nearestRoute(b.routes, p[0] + 3, p[1] - 40), last);
  assert.equal(nearestRoute([], 0, 0), -1);
});

test("a pad is brightest under the lamp and keeps the room's light far from it", () => {
  assert.equal(padLit(0, 500), 1);
  assert.equal(padLit(900, 500), 0.18);
  assert.ok(padLit(100, 500) > padLit(300, 500));
});

test("a pulse is fast but never a blink", () => {
  assert.equal(pulseMs(10, 1440), 260);
  assert.equal(pulseMs(5000, 1440), 820);
  assert.ok(pulseMs(600, 1440) > 260 && pulseMs(600, 1440) < 820);
});

test("progress runs over the pinned stretch only, and the calm layout has none", () => {
  assert.equal(progress(100, 900, 1400), 0);
  assert.equal(progress(1600, 900, 1400), 0.5);
  assert.equal(progress(9000, 900, 1400), 1);
  assert.equal(progress(1600, 900, 0), 0);
});

test("the camera starts at rest, never backs up, and is at the chip by the hand-off", () => {
  assert.equal(camera(0), 0);
  let prev = 0;
  for (let p = 0.02; p <= 1; p += 0.02) { const c = camera(p); assert.ok(c >= prev); prev = c; }
  assert.ok(Math.abs(camera(ARRIVE) - Z_END) < 1e-9);
  assert.ok(Math.abs(camera(1) - Z_END) < 1e-9);
  assert.equal(zoom(0), 0);
  assert.equal(zoom(Z_END), OCTAVES);
});

test("a plane grows as the camera nears it, shows only within reach, and is sharp one unit away", () => {
  const far = plane(3, 0, 900), mid = plane(3, 2, 900), near = plane(3, 2.7, 900), past = plane(3, 3.1, 900);
  assert.equal(far.o, 0, "beyond reach: still in the dark");
  assert.ok(Math.abs(mid.s - 1) < 1e-9 && mid.o === 1 && mid.blur === 0);
  assert.ok(near.s > 3 && near.o < 0.3 && near.blur > 0);
  assert.equal(plane(3, 1.85, 900).blur, 0, "and for a stretch either side of the focal plane");
  assert.deepEqual(past, { s: 0, o: 0, blur: 0 });
  // every headline gets its moment in focus before the camera stops
  for (const z of FACT_Z) assert.ok(z - 1 > 0 && z - 1 < Z_END);
});

test("the chip starts small, fills the screen at the end, and its lid clears for the section", () => {
  assert.ok(Math.abs(chip(0).s - 1 / Z_CHIP) < 1e-9);
  assert.equal(chip(0).lid, 0);
  assert.ok(chip(ARRIVE).s > 3 && chip(ARRIVE).lid > 0.99);
  assert.equal(chip(1).lid, 0);
});

test("the board stands still under the camera while the passage is pinned", () => {
  assert.equal(boardScroll(500, 900, 1400), 500);
  assert.equal(boardScroll(900, 900, 1400), 900);
  assert.equal(boardScroll(1700, 900, 1400), 900);
  assert.equal(boardScroll(2300, 900, 1400), 900);
  assert.equal(boardScroll(2500, 900, 1400), 1100);
  assert.equal(boardScroll(2500, 900, 0), 2500, "no pinned stretch: plain scroll");
});

test("the vanishing point is a grid crossing, so a whole number of octaves lands lines on lines", () => {
  const [x, y] = vanish(723, 1349);
  assert.equal(x % GRID, 0);
  assert.equal(y % GRID, 0);
  assert.ok(Math.abs(x - 723) <= GRID / 2 && Math.abs(y - 1349) <= GRID / 2);
  // a line k * GRID / 8 on the zoomed board sits at v + (k * GRID / 8 - v) * 8 on screen: a multiple of GRID again
  const k = 5, on = x + ((k * GRID) / 2 ** OCTAVES - x) * 2 ** OCTAVES;
  assert.equal(((on % GRID) + GRID) % GRID, 0);
});

test("headlines alternate sides and stay on a narrow stage", () => {
  assert.ok(factAt(0, 1)[0] < 0 && factAt(1, 1)[0] > 0 && factAt(2, 1)[0] < 0);
  assert.ok(squeeze(1440, 900) > 0.7);
  assert.ok(Math.abs(factAt(1, squeeze(390, 844))[0]) * 844 < 60, "a phone keeps them near the middle");
  assert.ok(Math.abs(factAt(1, squeeze(390, 844))[1]) > Math.abs(factAt(1, squeeze(1440, 900))[1]), "and passes them over and under the chip");
  assert.equal(sstep(0, 1, 0.5), 0.5);
});

test("the wafer is whole at rest, and the pointer only holds the die within its reach", () => {
  const ds = wafer(8);
  assert.equal(ds.length, 64);
  assert.equal(weight(ds[0], 0.5, 0.5), 1);
  assert.equal(weight(ds[0], 0.5 + REACH, 0.5), 0);
  const home = aim(ds, 0, 0, false, 8, rng(5));
  assert.ok(home.every((t, i) => t.ox === 0 && t.oy === 0 && !t.flip && t.sc === ds[i].c && t.sr === ds[i].r));
});

test("under the pointer some die slide away, some flip, some borrow a neighbour; then all go home", () => {
  const ds = wafer(8), rand = rng(5);
  const held = aim(ds, 4, 4, true, 8, rand);
  const slid = held.filter((t) => t.ox !== 0 || t.oy !== 0).length, flipped = held.filter((t) => t.flip).length;
  const swapped = held.filter((t, i) => t.sc !== ds[i].c || t.sr !== ds[i].r).length;
  assert.ok(slid > 0 && flipped > 0 && swapped > 0);
  assert.ok(held.every((t) => Math.abs(t.ox) <= 0.95 && Math.abs(t.oy) <= 0.95 && (t.ox === 0 || t.oy === 0)), "one axis, under a square");
  assert.ok(held.every((t) => t.sc >= 0 && t.sc < 8 && t.sr >= 0 && t.sr < 8));
  // a slide runs away from the pointer
  held.forEach((t, i) => { if (t.ox) assert.equal(Math.sign(t.ox), ds[i].c + 0.5 >= 4 ? 1 : -1); });
  const far = held.filter((_, i) => Math.hypot(ds[i].c + 0.5 - 4, ds[i].r + 0.5 - 4) > REACH);
  assert.ok(far.every((t) => t.ox === 0 && t.oy === 0 && !t.flip));
  const after = aim(ds, 4, 4, false, 8, rand);
  assert.ok(after.every((t, i) => t.ox === 0 && t.oy === 0 && !t.flip && t.sc === ds[i].c && t.sr === ds[i].r));
  assert.ok(ds.every((d) => !d.inside));
});

test("a die at the wafer's edge with nothing to borrow slides instead", () => {
  const d: Die = { c: 0, r: 0, kind: 0, dx: 1, dy: 0, sc: 0, sr: 0, inside: false };
  const seq = [0.8, 0.9, 0.2]; // borrow, vertical, one square
  let i = 0;
  deal(d, 0.5, -1, 8, () => seq[i++]); // the pointer is above: the die moves down, so its donor would be above the edge
  assert.equal(d.kind, 1);
  assert.deepEqual(target(d, 1), { ox: 0, oy: 0.95, flip: false, sc: 0, sr: 0 });
});

test("pieces tile the picture exactly, and the opening assembles from the middle outward", () => {
  assert.deepEqual(piece(0, 0, 8), ["0.000%", "0.000%"]);
  assert.deepEqual(piece(7, 7, 8), ["100.000%", "100.000%"]);
  assert.deepEqual(piece(0, 0, 1), ["0%", "0%"]);
  const s = scatter(8, rng(12));
  assert.equal(s.length, 64);
  assert.ok(s.every((t) => Math.abs(t.ox) <= 1.2 && Math.abs(t.oy) <= 1.2));
  assert.ok(s[0].delay > s[27].delay, "a corner waits longer than the centre");
  assert.ok(s.some((t) => t.flip) && s.some((t) => !t.flip));
  const a = rng(3), b = rng(3);
  assert.equal(a(), b(), "seeded: the same deal every visit");
});

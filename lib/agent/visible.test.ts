import test from "node:test";
import assert from "node:assert/strict";
import { clearRegion, clearSpot, coverLevel, coverage, intersect, largestClear, lookPoint, revealDelta, type Rect } from "./visible.ts";

const R = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
const view = R(0, 0, 1440, 900);
const header = R(0, 0, 1440, 64);
const docked = R(360, 254, 1080, 884); // the open chat panel, bottom centre
const detached = R(1000, 247, 1424, 652); // the chat floated to the right

test("intersect returns the overlap or null", () => {
  assert.deepEqual(intersect(R(0, 0, 10, 10), R(5, 5, 20, 20)), R(5, 5, 10, 10));
  assert.equal(intersect(R(0, 0, 10, 10), R(10, 0, 20, 10)), null);
});

test("clearRegion: the band above a docked panel beats the thin strips beside it", () => {
  assert.deepEqual(clearRegion(view, [header, docked]), R(0, 64, 1440, 254));
  // without the readability preference the taller strip would win on area
  assert.deepEqual(largestClear(view, [header, docked]), R(0, 64, 360, 900));
});

test("clearRegion: a window floated to the right leaves the left of the page", () => {
  assert.deepEqual(clearRegion(view, [header, detached]), R(0, 64, 1000, 900));
  assert.deepEqual(clearRegion(view, []), view);
  assert.equal(clearRegion(view, [R(-10, -10, 2000, 2000)]), null);
});

test("lookPoint is the middle of the clear region, else of the viewport", () => {
  assert.deepEqual(lookPoint(view, [header, docked]), { x: 720, y: 159 });
  assert.deepEqual(lookPoint(view, [R(0, 0, 1440, 900)]), { x: 720, y: 450 });
});

test("revealDelta: start puts a section's top at the top of the clear band", () => {
  assert.equal(revealDelta(R(0, 1200, 1440, 2000), view, [header, docked], "start"), 1200 - 80);
  // beside a right-hand window the section's left half is clear, so the band is the full height, not above the window
  assert.equal(revealDelta(R(0, 1200, 1440, 2000), view, [header, detached], "start"), 1200 - 80);
});

test("revealDelta: center leaves a visible target alone and centres a hidden one in the band", () => {
  assert.equal(revealDelta(R(600, 100, 700, 140), view, [header, docked]), 0);
  assert.equal(revealDelta(R(600, 500, 700, 540), view, [header, docked]), 500 - (64 + (190 - 40) / 2));
  // taller than the band: its top goes to the top of the band
  assert.equal(revealDelta(R(400, 800, 800, 1000), view, [header, docked]), 800 - 80);
});

test("revealDelta: a target outside the clear region's columns uses its own column", () => {
  const left = R(16, 76, 700, 800);
  // the card's column is clear only below the left-hand window
  assert.equal(revealDelta(R(20, 1000, 600, 1200), view, [header, left]), 1000 - 816);
  assert.equal(revealDelta(R(20, 1000, 600, 1200), view, [R(0, 0, 1440, 900)]), null);
});

test("clearSpot points at the visible part of a target, or nowhere", () => {
  assert.equal(clearSpot(R(400, 400, 800, 500), view, [header, docked]), null); // behind the panel
  assert.deepEqual(clearSpot(R(400, 200, 800, 400), view, [header, docked]), { x: 540, y: 227 }); // its top shows
  assert.deepEqual(clearSpot(R(10, 300, 50, 340), view, [header, docked]), { x: 30, y: 320 });
  assert.equal(clearSpot(R(10, 1000, 50, 1040), view, []), null); // off screen
});

test("coverage and coverLevel describe how much the chat hides", () => {
  assert.equal(coverage(R(0, 0, 720, 900), view), 0.5);
  assert.equal(coverage(R(2000, 0, 2100, 10), view), 0);
  assert.equal(coverLevel(coverage(R(0, 250, 390, 844), R(0, 0, 390, 844))), "most"); // a phone sheet
  assert.equal(coverLevel(coverage(docked, view)), "part");
  assert.equal(coverLevel(coverage(R(360, 836, 1080, 884), view)), undefined); // the closed bar
});

test("degenerate geometry: an empty view, a zero-size target, occluders outside the view", () => {
  const none = R(0, 0, 0, 0);
  assert.equal(clearRegion(none, []), null);
  assert.deepEqual(lookPoint(none, [header]), { x: 0, y: 0 }); // the view's own middle, never NaN
  assert.equal(revealDelta(R(0, 100, 100, 200), none, []), null);
  assert.equal(clearSpot(R(100, 100, 100, 100), view, []), null); // an empty anchor: nothing to point at
  assert.deepEqual(clearRegion(view, [R(-500, -500, -10, -10), R(2000, 0, 2400, 900)]), view); // off-screen layers hide nothing
  assert.equal(revealDelta(R(100, 150, 400, 150), view, [header, docked]), 0); // an empty anchor already in the clear band stays put
});

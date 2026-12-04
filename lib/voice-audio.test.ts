import { test } from "node:test";
import assert from "node:assert/strict";
import { FINE, FINE_EDGES, SILENT, TUNE, bandsOf, follow, follower, lag, lagLine, readBands, type Bands } from "./voice-audio.ts";

const finite = (o: object) => Object.values(o).flat().every(Number.isFinite);
const all = (v: number) => new Array(FINE).fill(v);
/** A 1024-bin byte spectrum over 0..24 kHz with `byte` in fromHz..toHz and silence elsewhere. */
function spec(byte: number, fromHz = 0, toHz = 24000): Uint8Array {
  const s = new Uint8Array(1024), per = 1024 / 24000;
  for (let i = Math.floor(fromHz * per); i < Math.min(1024, Math.ceil(toHz * per)); i++) s[i] = byte;
  return s;
}
/** Runs the follower for `secs` at 60 fps on fixed bands and returns the last frame's targets. */
function run(f = follower(), b: Bands, secs: number) {
  let m = follow(f, b, 1 / 60);
  for (let t = 1 / 60; t < secs; t += 1 / 60) m = follow(f, b, 1 / 60);
  return m;
}
const loud: Bands = { level: 0.9, low: 0.9, mid: 0.9, high: 0.6, fine: all(0.9) };

test("bandsOf: silence, room tone and empty input read as zero, with no NaN", () => {
  assert.deepEqual(bandsOf(new Uint8Array(0), 0, 24000), SILENT);
  assert.deepEqual(bandsOf(spec(0), 0, 24000), SILENT);
  assert.deepEqual(bandsOf(spec(60), 0, 24000), SILENT); // below the floor: room tone
  assert.deepEqual(bandsOf(spec(200), 100, 100), SILENT); // degenerate span
  assert.ok(finite(bandsOf([NaN, undefined as unknown as number, 300], 0, 300)));
});

test("bandsOf: loud everywhere is full, and each band hears only its own range", () => {
  assert.deepEqual(bandsOf(spec(255), 0, 24000), { level: 1, low: 1, mid: 1, high: 1, fine: all(1) });
  const hiss = bandsOf(spec(220, 2000, 6000), 0, 24000);
  assert.ok(hiss.high > 0.9 && hiss.low === 0 && hiss.mid < 0.05, JSON.stringify(hiss));
  const hum = bandsOf(spec(220, 100, 500), 0, 24000);
  assert.ok(hum.low > 0.9 && hum.high === 0 && hum.level < 0.4, JSON.stringify(hum));
  // the ElevenLabs SDK's arrays span 100..8000 Hz: the same edges still land in the right place
  const el = new Uint8Array(1024).fill(0);
  for (let i = 0; i < Math.round((400 / 7900) * 1024); i++) el[i] = 230;
  const b = bandsOf(el, 100, 8000);
  assert.ok(b.low > 0.9 && b.mid === 0 && b.high === 0, JSON.stringify(b));
});

test("bandsOf: louder speech reads louder", () => {
  assert.ok(bandsOf(spec(200), 0, 24000).level > bandsOf(spec(140), 0, 24000).level);
});

test("readBands reads an analyser through one reused buffer", () => {
  let seen = 0;
  const a = { frequencyBinCount: 1024, context: { sampleRate: 48000 }, getByteFrequencyData: (b: Uint8Array) => { seen = b.length; b.fill(255); } };
  assert.equal(readBands(a).level, 1);
  assert.equal(seen, 1024);
});

test("follow: silence is calm and finite", () => {
  const m = run(follower(), SILENT, 2);
  assert.deepEqual({ scale: m.scale, spike: m.spike, sq: m.sq, onset: m.onset }, { scale: 1, spike: 0, sq: 0, onset: 0 });
  assert.equal(m.amp, TUNE.ampRest);
  assert.equal(m.flow, TUNE.flowRest);
  assert.ok(finite(follow(follower(), { level: NaN, low: NaN, mid: NaN, high: NaN, fine: all(NaN) }, NaN)));
  assert.ok(finite(follow(follower(), undefined as unknown as Bands, 0.016)));
});

test("follow: loud is bigger, livelier and faster than soft", () => {
  const l = run(follower(), loud, 1), s = run(follower(), { level: 0.3, low: 0.3, mid: 0.3, high: 0.2, fine: all(0.3) }, 1);
  assert.ok(l.scale > s.scale && l.amp > s.amp && l.flow > s.flow);
  assert.ok(l.scale <= 1 + TUNE.scale && l.amp <= TUNE.ampRest + TUNE.amp);
});

test("follow: attack is quicker than release", () => {
  const f = follower();
  const up = run(f, loud, 0.1).level; // 100 ms after the voice starts
  run(f, loud, 2);
  const down = run(f, SILENT, 0.1).level; // 100 ms after it stops
  assert.ok(up > 1 - down + 0.1, `up ${up} vs fall ${0.9 - down}`);
});

test("follow: an onset kicks once, the swell decays, and a steady tone does not keep kicking", () => {
  const f = follower();
  run(f, SILENT, 0.5);
  let kicks = 0, peak = 0;
  for (let i = 0; i < 120; i++) { const m = follow(f, loud, 1 / 60); if (m.onset > 0) kicks++; peak = Math.max(peak, m.spike); }
  assert.equal(kicks, 1);
  assert.ok(peak > 0.02 && f.turn > 0);
  const later = run(f, loud, 2);
  assert.ok(later.spike < peak);
  // syllables: loud and quiet alternating at ~3 a second kick about once each
  const g = follower();
  let n = 0;
  for (let i = 0; i < 180; i++) if (follow(g, Math.floor(i / 10) % 2 ? SILENT : loud, 1 / 60).onset > 0) n++;
  assert.ok(n >= 6 && n <= 9, `kicks ${n}`);
});

test("follow: the spectral tilt squashes one way for bass and the other for hiss", () => {
  const bass = run(follower(), { level: 0.8, low: 1, mid: 0.4, high: 0, fine: all(0) }, 1), hiss = run(follower(), { level: 0.8, low: 0, mid: 0.4, high: 1, fine: all(0) }, 1);
  assert.ok(bass.sq > 0 && hiss.sq < 0 && hiss.spike > bass.spike);
});

test("lag returns the reading from that long ago, silence until there is one", () => {
  const l = lagLine(), a: Bands = { level: 0.5, low: 0.5, mid: 0.5, high: 0.5, fine: all(0.5) };
  assert.deepEqual(lag(l, 0, a, 0.05), SILENT);
  assert.deepEqual(lag(l, 0.03, loud, 0.05), SILENT);
  assert.deepEqual(lag(l, 0.06, loud, 0.05), a);
  assert.deepEqual(lag(l, 0.09, SILENT, 0.05), loud);
  assert.ok(l.at.length <= 3); // pruned as it goes
  assert.deepEqual(lag(lagLine(), 1, loud, 0), loud);
});

test("lag starts over after a pause in readings, so a stale reading never comes back", () => {
  const l = lagLine();
  lag(l, 0, loud, 0.05); lag(l, 0.03, loud, 0.05); lag(l, 0.06, loud, 0.05);
  assert.deepEqual(lag(l, 5, SILENT, 0.05), SILENT); // the reader came back seconds later: nothing old enough yet
  assert.equal(l.at.length, 1);
  lag(l, 6, loud, 0.05);
  assert.deepEqual(lag(l, 2, SILENT, 0.05), SILENT); // time ran backwards: clean too
});

test("fine bands: log-spaced over speech, each hears only its own range", () => {
  assert.equal(FINE_EDGES.length, FINE);
  assert.ok(Math.abs(FINE_EDGES[0][0] - 90) < 1e-9 && Math.abs(FINE_EDGES[FINE - 1][1] - 8000) < 1e-6);
  for (let i = 1; i < FINE; i++) assert.ok(Math.abs(FINE_EDGES[i][0] - FINE_EDGES[i - 1][1]) < 1e-9);
  const ess = bandsOf(spec(230, 4000, 8000), 0, 24000).fine; // an "s": all hiss, no voicing
  assert.ok(ess[FINE - 1] > 0.9 && ess[0] === 0 && ess[3] === 0, JSON.stringify(ess));
  const ah = bandsOf(spec(230, 120, 450), 0, 24000).fine; // an open vowel's body: low bands only
  assert.ok(ah[1] > 0.9 && ah[3] > 0.9 && ah[FINE - 1] === 0, JSON.stringify(ah));
});

test("follow: fine bands attack fast, release slower, settle to zero in silence", () => {
  const f = follower(), hiss: Bands = { level: 0.6, low: 0, mid: 0.2, high: 0.9, fine: all(0).map((_, i) => (i > 8 ? 0.9 : 0)) };
  const up = run(f, hiss, 0.06).fine; // 60 ms in
  assert.ok(up[FINE - 1] > 0.8 && up[0] === 0, JSON.stringify(up));
  const down = run(f, SILENT, 0.06).fine[FINE - 1]; // 60 ms after it stops: still on its way down
  assert.ok(down > 0.3 && down < 0.8, String(down));
  assert.ok(run(f, SILENT, 2).fine.every((v) => v < 0.01));
});

test("follow: each fine band is measured against its own peak, so a quiet band still moves", () => {
  const quiet: Bands = { level: 0.3, low: 0.3, mid: 0.1, high: 0, fine: all(0).map((_, i) => (i === 6 ? 0.3 : 0)) };
  assert.ok(run(follower(), quiet, 1).fine[6] > 0.8);
});

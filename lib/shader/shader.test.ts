import test from "node:test";
import assert from "node:assert/strict";
import { hexToVec3, createScaleController, createFpsAverager, createSlowDetector, MIN_SCALE } from "./helpers.ts";

test("hexToVec3 parses with and without #, falls back to black", () => {
  assert.deepEqual(hexToVec3("#ff0000"), [1, 0, 0]);
  assert.deepEqual(hexToVec3("00FF80"), [0, 1, 128 / 255]);
  assert.deepEqual(hexToVec3("nope"), [0, 0, 0]);
  assert.deepEqual(hexToVec3(undefined as unknown as string), [0, 0, 0]);
});

test("scale controller drops on sustained slow frames, never below the floor", () => {
  const c = createScaleController(0.5);
  for (let i = 0; i < 10; i++) c.push(16);
  assert.equal(c.scale, 0.5);
  for (let i = 0; i < 25; i++) c.push(40);
  assert.ok(Math.abs(c.scale - 0.4) < 1e-9);
  for (let i = 0; i < 2000; i++) c.push(40);
  assert.equal(c.scale, MIN_SCALE);
});

test("scale controller recovers slowly, stopping short of the scale that hurt", () => {
  const c = createScaleController(0.5);
  for (let i = 0; i < 25; i++) c.push(40); // 0.5 -> 0.4, ceiling 0.5
  for (let i = 0; i < 299; i++) c.push(10);
  assert.ok(Math.abs(c.scale - 0.4) < 1e-9); // not yet
  c.push(10);
  assert.ok(c.scale > 0.4 && c.scale <= 0.45 + 1e-9);
  for (let i = 0; i < 5000; i++) c.push(10);
  assert.ok(c.scale <= 0.45 + 1e-9);
});

test("alternating fast and slow frames never drop", () => {
  const c = createScaleController(0.6);
  for (let i = 0; i < 100; i++) c.push(i % 2 ? 30 : 10);
  assert.equal(c.scale, 0.6);
});

test("fps averager is a rolling window", () => {
  const a = createFpsAverager(4);
  assert.equal(a.fps, 0);
  [20, 20, 20, 20].forEach((d) => a.push(d));
  assert.equal(a.fps, 50);
  [10, 10, 10, 10].forEach((d) => a.push(d)); // old samples fall out
  assert.equal(a.fps, 100);
  assert.equal(a.size, 4);
});

test("slow detector needs consecutive slow windows", () => {
  const d = createSlowDetector(32, 2);
  assert.equal(d.push(20), false);
  assert.equal(d.push(60), false);
  assert.equal(d.push(20), false);
  assert.equal(d.push(25), true);
});

test("pointSeeds is deterministic and in [0,1)", async () => {
  const { pointSeeds } = await import("./helpers.ts");
  const a = pointSeeds(500), b = pointSeeds(500);
  assert.equal(a.length, 2000);
  assert.deepEqual(a, b);
  assert.ok(a.every((v) => v >= 0 && v < 1));
  const mean = a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(Math.abs(mean - 0.5) < 0.03);
  assert.notDeepEqual(pointSeeds(4, 2), pointSeeds(4, 1));
});

test("pointBudget: full on a laptop, fewer on a phone and on slow frames, floored", async () => {
  const { pointBudget } = await import("./helpers.ts");
  assert.equal(pointBudget(60000, 1440 * 900, 0.6, 0.6), 60000);
  assert.equal(pointBudget(60000, 2560 * 1440, 0.6, 0.6), 60000); // capped at the budget
  const phone = pointBudget(60000, 390 * 844, 0.6, 0.6);
  assert.ok(phone > 25000 && phone < 35000, String(phone));
  assert.ok(pointBudget(60000, 1440 * 900, 0.48, 0.6) < 40000);
  assert.equal(pointBudget(60000, 1440 * 900, 0.01, 0.6), 15000);
  assert.equal(pointBudget(60000, 0, 0.01, 0.6), 3750);
});

test("uniformFloats: plain uniforms take exactly their arity, arrays whole elements, trimmed to the end", async () => {
  const { uniformFloats } = await import("./helpers.ts");
  assert.equal(uniformFloats(1, 1, 1), 1);
  assert.equal(uniformFloats(4, 1, 4), 4);
  assert.equal(uniformFloats(4, 1, 3), 0); // wrong size for a vec4
  assert.equal(uniformFloats(4, 1, 8), 0); // a plain vec4 is not an array
  assert.equal(uniformFloats(4, 40, 160), 160);
  assert.equal(uniformFloats(4, 40, 8), 8); // the first two elements only
  assert.equal(uniformFloats(4, 40, 6), 0); // not whole vec4s
  assert.equal(uniformFloats(4, 30, 160), 120); // the driver kept 30 active: the surplus is dropped
  assert.equal(uniformFloats(0, 1, 1), 0); // unsupported type
  assert.equal(uniformFloats(1, 8, 0), 0);
});

test("voiceMoved: a frame is earned by a real change, and the fade's last frame always lands on silence", async () => {
  const { voiceMoved, SILENT, VOICE_STEP } = await import("./helpers.ts");
  assert.equal(voiceMoved(SILENT, SILENT), false);
  assert.equal(voiceMoved(SILENT, [0.5, 0, 0, 0]), true);
  assert.equal(voiceMoved([0.5, 0, 0, 0], [0.5 + VOICE_STEP / 2, 0, 0, 0]), false);
  assert.equal(voiceMoved([0.5, 0, 0, 0], [0.5, 0, 0, 0.2]), true); // any component counts
  assert.equal(voiceMoved([0.005, 0, 0, 0], SILENT), true); // under the step, but silence must be drawn
  assert.equal(voiceMoved([0.005, 0, 0, 0], [0, 0, 0, 0]), true); // silence however it is spelled
});

/** A stand-in page for the runtime: a canvas whose WebGL context accepts every call and records the uniform uploads,
 *  a frame queue run by hand, and a clock the test moves. No GL and no DOM library. */
function fakePage(uniforms: [string, number][]) {
  const G = globalThis as unknown as Record<string, unknown>;
  const K = { FLOAT: 5126, INT: 5124, BOOL: 35670, FLOAT_VEC2: 35664, FLOAT_VEC3: 35665, FLOAT_VEC4: 35666, COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3 };
  const sent: Record<string, number[]> = {}; // the last value uploaded per uniform
  const frames: ((t: number) => void)[] = [];
  const state = { now: 1000, lite: false, warns: [] as string[] };
  const gl = new Proxy(K as Record<string, unknown>, {
    get(t, k: string) {
      if (k in t) return t[k];
      if (k === "getShaderParameter") return () => true;
      if (k === "getProgramParameter") return (_p: unknown, what: number) => (what === K.ACTIVE_UNIFORMS ? uniforms.length : true);
      if (k === "getActiveUniform") return (_p: unknown, i: number) => ({ name: uniforms[i][0], type: uniforms[i][1], size: 1 });
      if (k === "getUniformLocation") return (_p: unknown, name: string) => ({ name });
      if (k === "getExtension") return () => null;
      if (/^uniform\d/.test(k)) return (loc: { name: string }, ...v: (number | number[])[]) => { sent[loc.name] = v.flat().map(Number); };
      return () => ({}); // create*, bind*, draw*, viewport …
    },
  });
  const canvas = { style: {}, width: 0, height: 0, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => gl, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
  class Observer { observe() {} disconnect() {} }
  Object.assign(G, {
    document: { hidden: false, createElement: () => canvas, addEventListener() {}, removeEventListener() {}, documentElement: { scrollHeight: 2000, classList: { add() {}, contains: (c: string) => c === "lite" && state.lite } } },
    window: { devicePixelRatio: 1 }, innerHeight: 800, scrollY: 0,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    IntersectionObserver: Observer, ResizeObserver: Observer, MutationObserver: Observer,
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: (f: (t: number) => void) => frames.push(f),
    cancelAnimationFrame: () => { frames.length = 0; },
  });
  Object.defineProperty(G, "performance", { value: { now: () => state.now }, configurable: true });
  console.warn = (m: string) => { state.warns.push(String(m)); };
  /** Runs the frames already waiting (a loop re-queues itself: that one waits for the next run). */
  const run = () => { for (const f of frames.splice(0)) f(state.now); };
  return { sent, frames, state, run, host: { appendChild() {} } as unknown as HTMLElement };
}

test("u_voice is a built-in: setUniform rejects it, setVoice feeds it (30 Hz, real changes only, never when calm)", async () => {
  const uniforms: [string, number][] = [["u_time", 5126], ["u_voice", 35666], ["u_gain", 5126]];
  const { sent, frames, state, run, host } = fakePage(uniforms);
  const rt = await import("./runtime.ts");
  const { GLSL_HEAD } = await import("./head.ts");
  assert.match(GLSL_HEAD, /uniform vec4 u_voice;/);
  const colors: [string, string, string, string] = ["#000000", "#111111", "#222222", "#333333"];
  const source = "uniform float u_gain; void main(){ gl_FragColor = vec4(u_voice.x * u_gain); }";

  // a looping look: the value rides the frames that are drawn anyway
  assert.equal(rt.mount(host, { source, colors, scale: 0.5 }, false), true);
  run();
  assert.deepEqual(sent.u_voice, [0, 0, 0, 0]);
  assert.equal(rt.setUniform("u_voice", [1, 1, 1, 1]), false);
  assert.ok(state.warns.some((w) => w.includes('setUniform("u_voice") ignored: built-in')));
  assert.equal(rt.setUniform("u_gain", 0.5), true); // a look's own uniform still goes through
  state.now += 100;
  assert.equal(rt.setVoice([0.5, 0.25, 0, 1]), true);
  run();
  assert.deepEqual(sent.u_voice, [0.5, 0.25, 0, 1]);
  assert.equal(rt.voiceLevel(), 0.5);
  state.now += 100;
  assert.equal(rt.setVoice([0.505, 0.25, 0, 1]), false); // under 0.01: not a new voice frame
  assert.equal(rt.setVoice([0.8, 0.25, 0, 1]), true);
  state.now += 10;
  assert.equal(rt.setVoice([0.9, 0.25, 0, 1]), false); // 10 ms after the last one: over 30 Hz
  state.now += 30;
  assert.equal(rt.setVoice([0.9, 0.25, 0, 1]), true);
  assert.equal(rt.setVoice(null), true); // silence is never held back
  run();
  assert.deepEqual(sent.u_voice, [0, 0, 0, 0]);
  assert.equal(rt.setVoice(null), false); // already silent: a no-op

  // an on-demand look: no loop, so a voice change asks for exactly one frame
  assert.equal(rt.mount(host, { source, colors, scale: 0.5, onDemand: true }, false), true);
  run();
  assert.equal(frames.length, 0);
  state.now += 100;
  assert.equal(rt.setVoice([0.3, 0, 0, 0]), true);
  assert.equal(frames.length, 1);
  run();
  assert.deepEqual(sent.u_voice, [0.3, 0, 0, 0]);
  assert.equal(frames.length, 0); // drawn once, then at rest again
  state.now += 100;
  assert.equal(rt.setVoice([0.3, 0, 0, 0]), false);
  assert.equal(frames.length, 0);

  // calm (performance mode): the page only ever gets silence
  state.lite = true; state.now += 100;
  assert.equal(rt.setVoice([0.9, 0, 0, 0]), true); // the one frame that clears what was showing
  run();
  assert.deepEqual(sent.u_voice, [0, 0, 0, 0]);
  assert.equal(rt.voiceLevel(), 0);
  state.now += 100;
  assert.equal(rt.setVoice([0.9, 0, 0, 0]), false);
  assert.equal(frames.length, 0);

  // an on-demand look that never reads u_voice is not redrawn for it
  state.lite = false;
  uniforms.splice(uniforms.findIndex(([n]) => n === "u_voice"), 1); // the next link finds no u_voice
  assert.equal(rt.mount(host, { source: "void main(){ gl_FragColor = vec4(1.); }", colors, scale: 0.5, onDemand: true }, false), true);
  run();
  state.now += 100;
  assert.equal(rt.setVoice([0.6, 0, 0, 0]), true);
  assert.equal(frames.length, 0);
  assert.equal(rt.voiceLevel(), 0.6); // still held for a look that draws without the shader (Corsa)
  rt.setVoice(null);

  rt.unmount();
});

test("every shader look reads u_voice in small doses, declares nothing twice and stays balanced", async () => {
  const { DESIGNS } = await import("../designs/registry.ts");
  const count = (s: string, ch: string) => s.split(ch).length - 1;
  const heard: string[] = [];
  for (const d of DESIGNS) {
    if (!d.shader) continue;
    const parts = [d.shader.source, d.shader.points?.vertex ?? "", d.shader.points?.fragment ?? ""];
    for (const src of parts) {
      assert.doesNotMatch(src, /uniform\s+vec4\s+u_voice/, `${d.id}: u_voice comes from the shared head`);
      assert.equal(count(src, "("), count(src, ")"), `${d.id}: parentheses`);
      assert.equal(count(src, "{"), count(src, "}"), `${d.id}: braces`);
      // each number that scales u_voice stays small: 15% of the effect it touches (.22 of Lumen's 1.5 is the largest)
      for (const m of src.matchAll(/(\d*\.\d+) \* (?:max\()?u_voice\./g)) assert.ok(Number(m[1]) <= 0.25, `${d.id}: ${m[0]}`);
    }
    if (parts.some((p) => p.includes("u_voice."))) heard.push(d.id);
  }
  // the looks that shipped with the living site: a look added later may join them, none of these may drop out
  for (const id of ["nimbus", "stipple", "glyph", "prism", "mercury", "thermal", "starlight", "tracker", "foil", "flux", "lucid", "clay", "lumen", "blueprint", "chladni", "cloudchamber", "corememory", "flinque", "photoelastic"]) assert.ok(heard.includes(id), id);
});

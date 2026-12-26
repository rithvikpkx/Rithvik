import test from "node:test";
import assert from "node:assert/strict";
import { BY_ID } from "../darkroom/registry.ts";
import { screenCalls } from "./tools.ts";
import { CONTROLS, MAX_STACK, needsClick, nudgeStep, operateError, operateLabel, rateGate, readSteps, stackLine, validateOperate, vibeSteps } from "./controls.ts";

const A = { songs: 3 };
const op = (target: string, action: string, args?: Record<string, unknown>) => ({ target, action, ...(args ? { args } : {}) });

test("controls: params are clamped through fill(), unknown keys dropped", () => {
  const v = validateOperate(op("darkroom", "add", { id: "vhs", intensity: 4, params: { bleed: 99, snow: -3, nope: 5 } }), A)!;
  assert.equal(v.intensity, "1");
  const p = JSON.parse(v.params);
  assert.deepEqual(Object.keys(p).sort(), ["bleed", "snow", "track"]);
  assert.equal(p.bleed, 14);
  assert.equal(p.snow, 0);
  // a choice is a whole option index: 1.5 would look up no palette and break the render
  assert.equal(JSON.parse(validateOperate(op("darkroom", "add", { id: "bayer", params: { pal: 1.5, size: 0.4 } }), A)!.params).pal, 2);
  assert.equal(readSteps('[{"id":"ascii","params":{"set":2.6,"ink":-4}}]')![0].params.set, 3);
  const s = JSON.parse(validateOperate(op("darkroom", "set_stack", { steps: [{ id: "halftone", params: { size: 1000 } }] }), A)!.steps);
  assert.equal(s[0].params.size, 24);
});

test("controls: the stack is capped at six steps", () => {
  const steps = ["vhs", "chroma", "scanlines", "halftone", "glitch", "threshold", "edges", "thermal"];
  const v = validateOperate(op("darkroom", "set_stack", { steps }), A)!;
  const s = JSON.parse(v.steps);
  assert.equal(s.length, MAX_STACK);
  assert.deepEqual(s.map((x: { id: string }) => x.id), steps.slice(0, 6));
  assert.ok(v.steps.length <= 1500);
  // the page side re-checks the same way
  assert.equal(readSteps(JSON.stringify(steps))!.length, MAX_STACK);
});

test("controls: unknown targets, actions, effects and presets are refused with a reason", () => {
  assert.equal(validateOperate(op("darkroom", "blur", { amount: 99 }), A), null);
  assert.match(operateError(op("darkroom", "blur"), A), /darkroom has no action "blur"; use preset, set_stack, add, nudge/);
  assert.match(operateError(op("kitchen", "play"), A), /no target "kitchen"; targets: darkroom, records/);
  assert.match(operateError(op("darkroom", "add", { id: "blurz" }), A), /no effect "blurz"; effect ids: halftone/);
  assert.match(operateError(op("darkroom", "preset", { name: "lomo" }), A), /no preset "lomo"; presets: vhs-90s/);
  assert.match(operateError(op("darkroom", "nudge", { id: "vhs", param: "size", by: 0.2 }), A), /vhs has no parameter "size"; its parameters: bleed, track, snow/);
  assert.match(operateError(op("records", "set", { knob: "volume" }), A), /records set needs value/);
  assert.equal(operateError(op("darkroom", "preset", { name: "vhs-90s" }), A), "");
  assert.equal(validateOperate(null, A), null);
  assert.equal(validateOperate("darkroom", A), null);
});

test("controls: prototype names are never targets, actions or values", () => {
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    assert.equal(validateOperate(op(k, "clear"), A), null, `target ${k}`);
    assert.match(operateError(op(k, "clear"), A), /operate has no target/);
    assert.equal(validateOperate(op("darkroom", k), A), null, `action ${k}`);
    assert.equal(validateOperate(op("site", "performance", { on: k }), A), null, `bool ${k}`);
    assert.equal(validateOperate(op("records", "set", { knob: k, value: 0.5 }), A), null, `knob ${k}`);
  }
  const v = validateOperate(op("darkroom", "add", { id: "vhs", params: JSON.parse('{"__proto__": {"bleed": 99}, "bleed": 2}') }), A)!;
  assert.deepEqual(JSON.parse(v.params), { bleed: 2, track: 0.6, snow: 0.5 });
  for (const val of Object.values(validateOperate(op("site", "performance", { on: "yes" }), A)!)) assert.equal(typeof val, "string");
});

test("controls: presets resolve by name, title or word; their steps exist", () => {
  assert.equal(validateOperate(op("darkroom", "preset", { name: "VHS 90s" }), A)!.name, "vhs-90s");
  assert.equal(validateOperate(op("darkroom", "preset", { name: "Oil paint" }), A)!.name, "oil-paint");
  assert.equal(validateOperate(op("darkroom", "preset", { name: "cctv" }), A)!.name, "security-cam");
  const steps = vibeSteps("vhs-90s")!;
  assert.deepEqual(steps.map((s) => s.id), ["vhs", "chroma", "scanlines"]);
  for (const s of steps) assert.deepEqual(Object.keys(s.params).sort(), BY_ID.get(s.id)!.params.map((p) => p.key).sort());
  assert.equal(vibeSteps("nope"), null);
});

test("controls: track numbers are bounded by the crate", () => {
  assert.equal(validateOperate(op("records", "track", { n: 2 }), A)!.n, "2");
  assert.equal(validateOperate(op("records", "track", { n: 4 }), A), null);
  assert.equal(validateOperate(op("records", "track", { n: 0 }), A), null);
  assert.equal(validateOperate(op("records", "track", { n: 1.5 }), A), null);
  assert.match(operateError(op("records", "track", { n: 9 }), A), /from 1 to 3/);
  assert.match(operateError(op("records", "track", { n: 1 }), {}), /crate is empty/);
});

test("controls: numbers must be finite; values clamp; booleans and enums are checked", () => {
  assert.equal(validateOperate(op("records", "set", { knob: "speed", value: "fast" }), A), null);
  assert.equal(validateOperate(op("records", "set", { knob: "speed", value: Infinity }), A), null);
  assert.equal(validateOperate(op("records", "set", { knob: "speed", value: 1.7 }), A)!.value, "1");
  assert.equal(validateOperate(op("records", "set", { knob: "speed", value: "0.3" }), A)!.value, ".3");
  assert.equal(validateOperate(op("records", "set", { knob: "pitch", value: 0.3 }), A), null);
  assert.equal(validateOperate(op("darkroom", "nudge", { by: Number.NaN }), A), null);
  assert.equal(validateOperate(op("darkroom", "nudge", { by: -7 }), A)!.by, "-1");
  assert.equal(validateOperate(op("darkroom", "add", { id: "vhs", params: { bleed: "lots" } }), A), null);
  assert.equal(validateOperate(op("records", "layer", { layer: "lofi", on: "on" }), A)!.on, "true");
  assert.equal(validateOperate(op("site", "performance", { on: false }), A)!.on, "false");
  assert.equal(validateOperate(op("site", "performance", { on: "maybe" }), A), null);
});

test("controls: flat args are read too, unknown keys are dropped, games have restart only", () => {
  assert.deepEqual(validateOperate({ target: "records", action: "seek", at: 0.25, url: "https://x" }, A), { target: "records", action: "seek", at: ".25" });
  assert.deepEqual(validateOperate(op("typeracer", "restart", { score: 999 }), A), { target: "typeracer", action: "restart" });
  assert.equal(validateOperate(op("typeracer", "score", { value: 999 }), A), null);
  assert.equal(validateOperate(op("Darkroom", "Clear"), A)!.action, "clear");
});

test("controls: artboard clear and exports always need a click; labels read well", () => {
  assert.ok(needsClick({ target: "artboard", action: "clear" }));
  assert.ok(needsClick({ target: "darkroom", action: "export" }));
  assert.ok(!needsClick({ target: "darkroom", action: "clear" }));
  assert.equal(operateLabel(validateOperate(op("darkroom", "preset", { name: "vhs-90s" }), A)!), "Apply VHS-90s in Darkroom");
  assert.equal(operateLabel(validateOperate(op("darkroom", "set_stack", { steps: ["vhs", "chroma"] }), A)!), "Apply VHS + Chromatic Aberration in Darkroom");
  assert.equal(operateLabel(validateOperate(op("darkroom", "nudge", { id: "glitch", by: 0.3 }), A)!), "More Glitch Slices in Darkroom");
  assert.equal(operateLabel(validateOperate(op("records", "set", { knob: "speed", value: 0.3 }), A)!), "Set Speed to 30%");
  assert.equal(operateLabel(validateOperate(op("angle", "restart"), A)!), "Restart Angle Approximator");
  assert.equal(operateLabel(validateOperate(op("site", "performance", { on: true }), A)!), "Turn on performance mode");
  assert.equal(operateLabel({ target: "darkroom", action: "blur" }), "");
});

test("controls: every target and action in the table has a label (the page drops a call it can't label)", () => {
  for (const [target, t] of Object.entries(CONTROLS)) for (const action of Object.keys(t.actions)) {
    assert.notEqual(operateLabel({ target, action, on: "true", by: "1", n: "1", knob: "speed", value: ".5", layer: "lofi", at: ".5", name: "vhs-90s", id: "vhs", steps: '[{"id":"vhs"}]' }), "", `${target}.${action}`);
  }
});

test("controls: nudge moves a share of the range, snaps to the step, and clamps", () => {
  const vhs = { id: "vhs", intensity: 1, params: { bleed: 9, track: 0.6, snow: 0.5 } };
  assert.equal(nudgeStep(vhs, undefined, 0.25).params.bleed, 12.5); // first param, range 0..14
  assert.equal(nudgeStep(vhs, "bleed", 1).params.bleed, 14);
  assert.equal(nudgeStep(vhs, "snow", -0.2).params.snow, 0.3);
  assert.equal(nudgeStep(vhs, "intensity", -0.4).intensity, 0.6);
  assert.deepEqual(nudgeStep(vhs, "nope", 0.5), vhs);
  const ascii = { id: "ascii", intensity: 1, params: { cell: 8, set: 0, ink: 1 } };
  assert.equal(nudgeStep(ascii, "set", 0.4).params.set, 1); // a choice moves to the nearest option
});

test("controls: the state line names effects only, and never the visitor's file", () => {
  const steps = readSteps(JSON.stringify([{ id: "vhs", params: { bleed: 8, track: 0.55 } }, { id: "scanlines", intensity: 0.7 }]))!;
  assert.equal(stackLine(steps, false), "Stack: VHS (bleed 8, track .55, snow .5) → CRT at 70% (pitch 3, mask .5, curve .35) on the portrait.");
  assert.match(stackLine(steps, true), /on your photo\.$/);
  assert.equal(stackLine([], true), "Stack empty: the plain picture, on your photo.");
  assert.match(stackLine(readSteps('["ascii"]')!, false), /set Classic, ink Dark on light/);
});

test("controls: rateGate allows one change per 3 s and three per 10 s", () => {
  const ok = rateGate();
  assert.ok(ok(0));
  assert.ok(!ok(1000));
  assert.ok(ok(3000));
  assert.ok(ok(6000));
  assert.ok(!ok(9500)); // three in the last 10 s
  assert.ok(ok(10_000)); // the first has aged out
});

test("controls: screenCalls acts at once, makes operate a button with Wingsuit off, and always keeps clear and export as buttons", async () => {
  const T = { projects: [], roles: [], games: [], looks: [], places: [], songs: 2 };
  const c = (args: unknown) => ({ id: "c1", name: "operate", arguments: JSON.stringify(args) });
  const voice = { immediate: true, live: true };
  const typed = await screenCalls([c(op("darkroom", "preset", { name: "vhs-90s" }))], T);
  assert.deepEqual(typed.kept[0].args, { target: "darkroom", action: "preset", name: "vhs-90s" });
  assert.match(typed.replies[0].content, /Offered as a button/);
  assert.match((await screenCalls([c(op("records", "play"))], T, new Date(), undefined, voice)).replies[0].content, /^Sent to the visitor's page/);
  assert.match((await screenCalls([c(op("artboard", "clear"))], T, new Date(), undefined, voice)).replies[0].content, /Offered as a button/);
  const bad = await screenCalls([c(op("darkroom", "blur", { amount: 99 }))], T, new Date(), undefined, voice);
  assert.equal(bad.kept.length, 0);
  assert.match(bad.replies[0].content, /^Rejected: darkroom has no action "blur"; use preset/);
  assert.equal((await screenCalls([c(op("darkroom", "state"))], T)).kept.length, 0, "typed chat can't read a toy's state back");
  assert.equal((await screenCalls([c(op("darkroom", "state"))], T, new Date(), undefined, voice)).kept.length, 1);
});

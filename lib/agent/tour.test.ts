import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../content/fixture.ts";
import type { Content } from "../content/types.ts";
import { SECTION_IDS, screenCalls, toolDefs, validateToolCall, type Allowed } from "./tools.ts";
import { MAX_LINE_WORDS, TOUR_KINDS, TOUR_STARTED, buildTour, isTourKind, tourLine, type TourStep } from "./tour.ts";
import { DARKROOM_EFFECTS, DEMO_LOOKS, TOUR_DEMOS, TOUR_FEATURES, TOUR_PRESET, demoLook, isTourDemo, isTourFeature } from "./tour-features.ts";

/** Content with a graduation date and a GPA planted everywhere a careless builder might read them. */
const planted: Content = {
  ...fixture,
  line: "Building intelligent software. Graduating May 2028 with a 3.9 GPA.",
  status: "CS + Math @ Purdue, class of 2028",
  education: { ...fixture.education, grad: "May 2028" },
  numbers: [["3.9", "GPA"], ...fixture.numbers],
};

/** True when a step's target names something the page carries for this content. */
function targetExists(c: Content, s: TourStep): boolean {
  if (s.action === "case") return c.projects.some((p) => p.slug === s.target);
  if (s.action === "section") {
    const t = s.target ?? "";
    return SECTION_IDS.includes(t) || c.projects.some((p) => `project-${p.slug}` === t) || c.experience.some((r) => `experience-${r.slug}` === t);
  }
  if (s.action === "feature") return isTourFeature(s.target);
  if (s.action === "demo" || s.action === "undo") return isTourDemo(s.target) && (s.at === undefined || isTourFeature(s.at));
  return s.target === undefined;
}

/** Every line a stop can speak: its line, and its alt for when a demo can't run. */
const spoken = (steps: TourStep[]) => steps.flatMap((s) => (s.alt ? [s.line, s.alt] : [s.line]));
/** Each kind in typed chat and in voice, with and without a look to demo. */
const VARIANTS = [{}, { voice: true }, { look: "Prism" }, { look: "Prism", voice: true }];

test("tour: every kind builds, every target exists, lines (and alts) fit and are speakable", () => {
  for (const kind of TOUR_KINDS) for (const o of VARIANTS) {
    const steps = buildTour(fixture, kind, undefined, o);
    assert.ok(steps.length >= 5, kind);
    for (const s of steps) {
      assert.ok(targetExists(fixture, s), `${kind}: ${s.action} ${s.target}`);
      for (const l of spoken([s])) {
        assert.ok(l.split(/\s+/).length <= MAX_LINE_WORDS, `${kind}: ${l}`);
        assert.ok(l.length > 0 && !/[<>]/.test(l) && /[.!?]$/.test(l), `${kind}: ${l}`);
      }
      assert.ok(s.label);
    }
    assert.equal(steps[0].target, "top");
    assert.equal(steps[steps.length - 1].target, "contact");
  }
});

test("tour: stop counts and shapes per kind", () => {
  const quick = buildTour(fixture, "quick");
  assert.deepEqual(quick.map((s) => s.action), ["section", "case", "close-case", "section", "section", "feature", "feature", "section"]);
  assert.match(quick[5].line, /I'm RAG/);
  assert.equal(quick[1].target, fixture.projects[0].slug);
  const eng = buildTour(fixture, "engineer");
  assert.equal(eng.length, 7);
  assert.deepEqual(eng.slice(1, 4).map((s) => s.action), ["case", "case", "case"]);
  assert.match(eng[1].line, new RegExp(fixture.projects[0].tags[0]));
  const rec = buildTour(fixture, "recruiter");
  assert.deepEqual(rec.map((s) => s.action), ["section", "section", "section", "resume", "close-resume", "section"]);
  assert.match(rec[4].line, /500\+ learners/);
});

test("tour: an engineer tour starts at the focus project (slug or title), and ignores an unknown one", () => {
  assert.equal(buildTour(fixture, "engineer", "qrify")[1].target, "qrify");
  assert.equal(buildTour(fixture, "engineer", "BoilerFrame")[1].target, "boilerframe");
  assert.equal(buildTour(fixture, "engineer", "nope")[1].target, fixture.projects[0].slug);
});

test("tour: never a GPA or a graduation date, whatever the content holds", () => {
  for (const kind of TOUR_KINDS) {
    const text = VARIANTS.flatMap((o) => spoken(buildTour(planted, kind, undefined, o))).join(" ");
    assert.doesNotMatch(text, /GPA|2028|3\.9|\bgraduat|class of/i, kind);
  }
});

test("tour: the shorthand for a graduation year or a grade is private too", () => {
  const sly: Content = {
    ...fixture,
    status: "CS + Math @ Purdue '28",
    line: "Expected May 2028. Building intelligent software.",
    numbers: [["3.85/4.0", "at Purdue"], ...fixture.numbers],
    experience: fixture.experience.map((r, i) => (i === 0 ? { ...r, desc: ["Grad in 2028, Dean's list.", ...r.desc] } : r)),
  };
  for (const kind of TOUR_KINDS) {
    const text = spoken(buildTour(sly, kind, undefined, { look: "Prism" })).join(" ");
    assert.doesNotMatch(text, /'28|2028|3\.85|\bgrad\b/i, kind);
  }
  assert.equal(tourLine("Building rithvik.ai", "Back in the '90s"), "Building rithvik.ai. Back in the '90s.");
});

test("tour: tourLine keeps whole parts within the cap, cuts a lone long one, makes symbols speakable", () => {
  const long = Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ");
  assert.equal(tourLine(long).split(" ").length, MAX_LINE_WORDS);
  assert.equal(tourLine("Short one", long), "Short one.");
  assert.equal(tourLine("CS + Math @ Purdue"), "CS and Math at Purdue.");
  assert.equal(tourLine("Hi <say>x</say>"), "Hi say x /say.");
  assert.equal(tourLine(undefined, "", "Done!"), "Done!");
  // markup is cleaned before the words are counted, so it can't push a line past the cap
  const tagged = Array.from({ length: 14 }, (_, i) => `<b>w${i}</b>`).join(" ");
  assert.ok(tourLine(tagged).split(/\s+/).length <= MAX_LINE_WORDS);
});

test("tour: missing content drops its stops instead of pointing at nothing", () => {
  const bare: Content = { ...fixture, projects: [], experience: [], numbers: [] };
  for (const kind of TOUR_KINDS) for (const s of buildTour(bare, kind)) assert.ok(targetExists(bare, s), `${kind}: ${s.action}`);
  assert.ok(isTourKind("quick") && !isTourKind("grand") && !isTourKind(3));
});

const A: Allowed = { projects: [{ slug: "boilerframe", title: "BoilerFrame" }], roles: [], games: [], looks: [], places: [] };
const call = (name: string, args: unknown, id = "t1") => ({ id, name, arguments: JSON.stringify(args) });

test("tour tools: start_tour and tour_control validate names only, in both modes", () => {
  assert.deepEqual(validateToolCall(call("start_tour", { kind: "Engineer", focus: "boilerframe" }), A)?.args, { kind: "engineer", focus: "boilerframe" });
  assert.deepEqual(validateToolCall(call("start_tour", { kind: "quick" }), A)?.args, { kind: "quick" });
  assert.equal(validateToolCall(call("start_tour", { kind: "grand" }), A), null);
  assert.equal(validateToolCall(call("start_tour", { kind: "quick", focus: "evil" }), A), null);
  assert.deepEqual(validateToolCall(call("tour_control", { action: "resume" }), A)?.args, { action: "resume" });
  assert.equal(validateToolCall(call("tour_control", { action: "rewind" }), A), null);
  const names = toolDefs(A).map((d) => d.function.name);
  assert.ok(names.includes("start_tour") && names.includes("tour_control"));
});

test("tour tools: voice starts at once and is told to stay quiet; typed chat gets a button", async () => {
  const voice = await screenCalls([call("start_tour", { kind: "quick" })], A, new Date(), undefined, { immediate: true, live: true });
  assert.equal(voice.replies[0].content, TOUR_STARTED);
  const typed = await screenCalls([call("start_tour", { kind: "quick" })], A);
  assert.match(typed.replies[0].content, /Offered as a button/);
  const ctl = await screenCalls([call("tour_control", { action: "stop" })], A);
  assert.equal(ctl.kept.length, 1);
});

test("tour tools: start_tour takes the full tour, and the tool says when to pick it", () => {
  assert.deepEqual(validateToolCall(call("start_tour", { kind: "Full" }), A)?.args, { kind: "full" });
  const def = toolDefs(A).find((d) => d.function.name === "start_tour")!;
  assert.match(def.function.description, /full: .*what can you do/);
});

test("full tour: the highlights, then every RAG capability, in 12-16 stops", () => {
  const full = buildTour(fixture, "full", undefined, { look: "Prism" });
  assert.ok(full.length >= 12 && full.length <= 16, String(full.length));
  const text = full.map((s) => s.line).join(" ");
  // each capability named: voice and its picker, cursor mode, the code walk, the resume, recruiter mode, Play and its
  // toys, Darkroom, the record player, looks and performance mode, the whiteboard, X-ray, co-pilot, memory, email
  for (const w of [/voice button, pick a voice/, /cursor mode/, /real code/, /the resume/, /recruiter mode/, /Play section holds \d+ toys/,
    /Darkroom/, /record player/, /Here's Prism/, /performance switch/, /whiteboard/, /X-ray/, /stop commenting/, /forget me/, /draft an email/]) {
    assert.match(text, w);
  }
  assert.match(buildTour(fixture, "full", undefined, { voice: true }).map((s) => s.line).join(" "), /You're talking to me now/);
});

test("full tour: a tour only scrolls, opens and closes the case or resume, points, and runs its two demos", () => {
  const allowed = new Set(["section", "case", "close-case", "resume", "close-resume", "feature", "demo", "undo"]);
  for (const kind of TOUR_KINDS) {
    for (const s of buildTour(fixture, kind, undefined, { look: "Prism" })) {
      assert.ok(allowed.has(s.action), `${kind}: ${s.action}`);
      // nothing that sends, books, leaves the page or starts a game
      assert.doesNotMatch(`${s.action} ${s.target ?? ""}`, /compose|email|meeting|recruit|game|artboard|xray|diagram/i);
    }
  }
  assert.deepEqual([...TOUR_DEMOS], ["look", "darkroom"]);
});

test("full tour: every demo is undone by a later stop, and every undo follows its demo", () => {
  for (const o of VARIANTS) {
    const steps = buildTour(fixture, "full", undefined, o);
    const demos = steps.flatMap((s, i) => (s.action === "demo" ? [[s.target, i] as const] : []));
    assert.deepEqual(demos.map(([t]) => t).sort(), ["darkroom", "look"]);
    for (const [t, i] of demos) {
      const u = steps.findIndex((s) => s.action === "undo" && s.target === t);
      assert.ok(u > i, `${t} is undone after it runs`);
    }
    for (const s of steps.filter((x) => x.action === "demo" || x.action === "undo")) assert.ok(s.alt, `${s.action} ${s.target} has a fallback line`);
    assert.equal(steps.filter((s) => s.action === "undo").length, demos.length);
  }
  // without a look to show, the look demo says only what it would have described
  const bare = buildTour(fixture, "full").find((s) => s.action === "demo" && s.target === "look")!;
  assert.equal(bare.line, bare.alt);
});

test("tour features: the demo look skips the visitor's own and anything not on offer", () => {
  const offered = DEMO_LOOKS.map((id) => ({ id, name: id.toUpperCase() }));
  assert.deepEqual(demoLook("github-light", offered), { id: DEMO_LOOKS[0], name: DEMO_LOOKS[0].toUpperCase() });
  assert.equal(demoLook(DEMO_LOOKS[0], offered)?.id, DEMO_LOOKS[1]);
  assert.equal(demoLook("nimbus", [{ id: "nimbus", name: "Nimbus" }]), null);
  assert.equal(demoLook("x", []), null);
  assert.ok(!DEMO_LOOKS.includes("corsa" as never)); // the three.js look is too heavy to switch to mid-tour
  assert.ok(isTourDemo("look") && !isTourDemo("composer") && isTourFeature("voice") && !isTourFeature("toString"));
});

test("tour features: the Darkroom preset exists and stands still; the effect count matches the registry", async () => {
  const { VIBE_BY_NAME } = await import("../darkroom/vibes.ts");
  const { BY_ID, EFFECTS } = await import("../darkroom/registry.ts");
  const v = VIBE_BY_NAME.get(TOUR_PRESET);
  assert.ok(v);
  for (const s of v.steps) assert.ok(BY_ID.get(s.id) && !BY_ID.get(s.id)!.animated, s.id);
  assert.equal(DARKROOM_EFFECTS, EFFECTS.length);
});

test("tour features: every element a stop points at is rendered by a component", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const root = new URL("../../components/", import.meta.url);
  const src = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(new URL(f, root), "utf8")).join("\n");
  for (const [f, sels] of Object.entries(TOUR_FEATURES)) {
    for (const sel of sels) for (const [, cls] of sel.matchAll(/\.([\w-]+)/g)) assert.match(src, new RegExp(`["\`\\s]${cls}["\`\\s]`), `${f}: .${cls}`);
  }
});

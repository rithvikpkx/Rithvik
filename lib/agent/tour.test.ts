import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../content/fixture.ts";
import type { Content } from "../content/types.ts";
import { SECTION_IDS, screenCalls, toolDefs, validateToolCall, type Allowed } from "./tools.ts";
import { MAX_LINE_WORDS, TOUR_KINDS, TOUR_STARTED, buildTour, isTourKind, tourLine, type TourStep } from "./tour.ts";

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
  return s.target === undefined;
}

test("tour: every kind builds, every target exists, lines fit and are speakable", () => {
  for (const kind of TOUR_KINDS) {
    const steps = buildTour(fixture, kind);
    assert.ok(steps.length >= 5, kind);
    for (const s of steps) {
      assert.ok(targetExists(fixture, s), `${kind}: ${s.action} ${s.target}`);
      assert.ok(s.line.split(/\s+/).length <= MAX_LINE_WORDS, `${kind}: ${s.line}`);
      assert.ok(s.line.length > 0 && !/[<>]/.test(s.line));
      assert.ok(s.label);
    }
    assert.equal(steps[0].target, "top");
    assert.equal(steps[steps.length - 1].target, "contact");
  }
});

test("tour: stop counts and shapes per kind", () => {
  const quick = buildTour(fixture, "quick");
  assert.deepEqual(quick.map((s) => s.action), ["section", "case", "close-case", "section", "section", "section"]);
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
    const text = buildTour(planted, kind).map((s) => s.line).join(" ");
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
    const text = buildTour(sly, kind).map((s) => s.line).join(" ");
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

import { test } from "node:test";
import assert from "node:assert/strict";
import { alignLines, checkResumeSteps, hasPrivate, lineKey, neverGlow, numberResume, parseResumeWalk, resumeLines, screenResumeWalk, sectionOf, MAX_RESUME_LINE, MAX_RESUME_LINES, MAX_RESUME_RANGE, RESUME_SHOWN, RESUME_STEPS_HELP, type ResumeWalk } from "./resume-walk.ts";
import { screenCalls, toolDefs, validateToolCall, type Allowed, type ToolCtx } from "./tools.ts";
import { BURST_CAP, budgetChecks, budgetClass } from "./voice-budget.ts";

// A resume as the Google Doc's text export gives it (tab stops, bullets, blank lines), after the sync's redaction.
const RESUME = [
  "RITHVIK PRAVEEN KUMAR",
  "rithvik@example.com | github.com/rithvikpkx | rithvik.ai",
  "",
  "EDUCATION",
  "Purdue University\tWest Lafayette, IN",
  "B.S. Computer Science and Mathematics\tGPA: 3.9",
  "",
  "EXPERIENCE",
  "StarSling\tSan Francisco, CA",
  "Software Engineering Intern\tMay 2026 - Aug 2026",
  "* Built the agent runtime's retry layer",
  "* Cut cold starts by 40%",
  "Snowball Lab\tWest Lafayette, IN",
  "Software Engineering Intern\tJan 2026 - Present",
  "* Trained TinyML models for 16-channel EEG",
  "",
  "PROJECTS",
  "BoilerFrame | Python, React",
  "* Finds a face in hours of lecture video",
].join("\n");
const LINES = resumeLines(RESUME);
const step = (from: number, to: number, say = "This is where it starts.") => ({ from, to, say });

test("resumeLines: non-blank lines, whitespace collapsed, numbered from 1", () => {
  assert.equal(LINES.length, 16);
  assert.equal(LINES[0], "RITHVIK PRAVEEN KUMAR");
  assert.equal(LINES[3], "Purdue University West Lafayette, IN"); // the tab stop is one space
  assert.equal(numberResume(LINES).split("\n")[7], "  8|Software Engineering Intern May 2026 - Aug 2026");
  assert.deepEqual(resumeLines(""), []);
  assert.deepEqual(resumeLines("a\r\n\r\n  \r\nb\u0000c"), ["a", "b c"]);
  assert.deepEqual(resumeLines("SKILLS\n________________\n* Python\n | \n"), ["SKILLS", "* Python"], "a ruled line is nothing to point at");
});

test("resumeLines: capped in lines and in line length", () => {
  const long = resumeLines(Array.from({ length: MAX_RESUME_LINES + 30 }, (_, i) => `line ${i}`).join("\n"));
  assert.equal(long.length, MAX_RESUME_LINES);
  assert.equal(resumeLines("x".repeat(MAX_RESUME_LINE + 80))[0].length, MAX_RESUME_LINE + 1); // cut, with an ellipsis
});

test("privacy: a phone number or a graduation date never becomes a line the walk can point at", () => {
  const lines = resumeLines("Rithvik\n(617) 555-0123 | rithvik@example.com\nPurdue University, Expected May 2029\nSkills: Python");
  assert.ok(!lines.join("\n").includes("555"));
  assert.ok(!lines.join("\n").includes("2029"));
  assert.match(checkResumeSteps([step(2, 2)], lines)!, /^line 2 holds a detail that is never shown or spoken/);
  assert.match(checkResumeSteps([step(1, 4)], lines)!, /^line 2 holds/, "a range over a withheld line is refused too");
  assert.equal(checkResumeSteps([step(1, 1), step(4, 4)], lines), null);
  assert.ok(hasPrivate("call 617-555-0123") && hasPrivate("graduating in 2029") && !hasPrivate("16-channel EEG, 2025 - 2026"));
});

test("privacy: a step's say never carries a phone number, a graduation date or the GPA", () => {
  for (const say of ["Call him on 617 555 0123.", "He graduates in May 2029.", "Note the 3.9 GPA here.", "A strong grade point average."]) {
    assert.match(checkResumeSteps([step(1, 1, say)], LINES)!, /^a step's say never mentions/, say);
  }
  assert.equal(checkResumeSteps([step(4, 4, "He studies computer science and math.")], LINES), null, "pointing at the school is fine; saying the number is not");
  assert.match(checkResumeSteps([step(5, 5, "He studies computer science and math.")], LINES)!, /^line 5 holds a detail/, "nor is pointing at the line that shows the GPA");
});

test("privacy: a graduation date with no 'expected' wording is withheld under Education and beside a degree", () => {
  const raw = [
    "EDUCATION",
    "PURDUE UNIVERSITY", // a school in capitals is not a new section
    "WEST LAFAYETTE, IN", // nor is a place in capitals
    "B.S. Computer Science\tAug 2025 – May 2029",
    "3.74 / 4.00",
    "Dean's List, Fall 2025",
    "EXPERIENCE",
    "Snowball Lab, Purdue University\tJan 2026 - Present", // a role at a university keeps its dates
    "Software Engineering Intern\tMay 2026 - Aug 2026",
    "PROJECTS",
    "Online M.S. in Data Science coursework, 2024", // a degree outside Education still dates it
  ].join("\n");
  const lines = resumeLines(raw);
  assert.ok(!/2029|2025|2024/.test(lines.slice(0, 6).join("\n") + lines[10]), lines.join("\n"));
  assert.equal(lines[3], "B.S. Computer Science [graduation date withheld]");
  assert.equal(lines[7], "Snowball Lab, Purdue University Jan 2026 - Present");
  assert.equal(lines[8], "Software Engineering Intern May 2026 - Aug 2026");
  assert.deepEqual(resumeLines(lines.join("\n")), lines, "withholding twice changes nothing");
  assert.match(checkResumeSteps([step(4, 4)], lines)!, /^line 4 holds a detail/);
  assert.match(checkResumeSteps([step(5, 5)], lines)!, /^line 5 holds a detail/, "the bare GPA line");
  assert.equal(checkResumeSteps([step(2, 2, "Purdue, for computer science.")], lines), null);
  assert.match(checkResumeSteps([step(2, 2, "He started at Purdue in 2025.")], lines)!, /^a step's say never mentions/, "no year at all in an Education step");
  assert.equal(checkResumeSteps([step(8, 9, "Research since 2026, and a summer internship.")], lines), null, "years are fine on roles");
  for (const say of ["He'll finish his degree in 2029.", "In 2029 he graduates.", "Class of 2029, by the way."]) {
    assert.match(checkResumeSteps([step(8, 8, say)], lines)!, /^a step's say never mentions/, say);
  }
  // a frame carrying the raw date is withheld on the page too
  assert.deepEqual(parseResumeWalk({ lines: ["EDUCATION", "Purdue University 2025 - 2029", "Built things"], steps: [step(3, 3)] })!.lines[1], "Purdue University [graduation date withheld]");
});

test("neverGlow: the page's blocks that show a private detail, in reading order", () => {
  const page = ["Rithvik", "rithvik@example.com | (617) 555-0123", "Education", "Purdue University", "Aug 2025 – May 2029", "GPA: 3.74/4.00",
    "Experience", "Intern, May 2026 - Aug 2026", "Graduating May 2029"];
  assert.deepEqual(neverGlow(page), [false, true, false, false, true, true, false, false, true]);
  assert.deepEqual(neverGlow([]), []);
});

test("checkResumeSteps: every range inside the numbered resume, one thing per step", () => {
  assert.equal(checkResumeSteps([step(1, 2), step(7, 10), step(16, 16)], LINES), null);
  for (const bad of [step(0, 2), step(3, 2), step(16, 17), step(40, 41), step(1.5, 2)]) {
    assert.match(checkResumeSteps([step(1, 1), bad], LINES)!, /^lines must be between 1 and 16 of the numbered Resume in your instructions; fix step 2 and call show_resume once more\.$/, JSON.stringify(bad));
  }
  const many = Array.from({ length: 40 }, (_, i) => `line ${i}`);
  assert.equal(checkResumeSteps([step(1, MAX_RESUME_RANGE)], many), null);
  assert.match(checkResumeSteps([step(1, MAX_RESUME_RANGE + 1)], many)!, /12 lines at most; narrow step 1/);
  assert.match(checkResumeSteps([step(1, 1)], [])!, /^there is no resume text/);
  assert.match(checkResumeSteps([], LINES)!, /^give one to 6 steps/);
});

test("sectionOf: the nearest heading at or above a line", () => {
  assert.equal(sectionOf(LINES, 1), "Rithvik Praveen Kumar");
  assert.equal(sectionOf(LINES, 5), "Education");
  assert.equal(sectionOf(LINES, 12), "Experience");
  assert.equal(sectionOf(LINES, 16), "Projects");
  assert.equal(sectionOf(["Technical Skills:", "Python, Rust"], 2), "Technical Skills"); // a usual name needn't be in capitals
  assert.equal(sectionOf(["Built a thing.", "And another."], 2), "");
});

test("lineKey: a line compares equal however it is rendered", () => {
  assert.equal(lineKey("* Cut cold starts by 40%"), lineKey("Cut  cold starts by 40 %"));
  assert.equal(lineKey("Software Engineering Intern\tMay 2026 – Aug 2026"), "softwareengineeringinternmay2026aug2026");
  assert.equal(lineKey("Café résumé"), "caferesume");
  assert.equal(lineKey(" · | "), "");
});

test("alignLines: lines find their blocks in order, repeats included", () => {
  const keys = LINES.map(lineKey);
  // the page as the HTML export renders it: the same blocks, plus one the text export doesn't have
  const page = [...keys.slice(0, 2), lineKey("Page 1"), ...keys.slice(2)];
  const at = alignLines(keys, page);
  assert.deepEqual(at.slice(0, 2), [[0], [1]]);
  assert.deepEqual(at.slice(2), keys.slice(2).map((_, i) => [i + 3]));

  // "Software Engineering Intern" twice with the same dates: each lands under its own employer
  const twice = ["a", "intern2026", "builtretries", "b", "intern2026", "trainedmodels"];
  assert.deepEqual(alignLines(twice, twice), [[0], [1], [2], [3], [4], [5]]);
  assert.deepEqual(alignLines(twice, ["a", "intern2026", "builtretries", "b", "trainedmodels"]), [[0], [1], [2], [3], [], [4]], "a block the page lacks is no match, and never shifts the rest");
  assert.deepEqual(alignLines(["x", "y"], []), [[], []]);
  assert.deepEqual(alignLines(["", "y"], ["", "y"]), [[], [1]], "an empty key (a line of punctuation) matches nothing");
});

test("alignLines: a paragraph the Doc breaks over two lines is one block on the page", () => {
  const lines = ["experience", "starslingsanfrancisco", "softwareengineeringintern", "builtretrylayer"];
  const page = ["experience", "starslingsanfranciscosoftwareengineeringintern", "builtretrylayer"];
  assert.deepEqual(alignLines(lines, page), [[0], [1], [1], [2]]);
  // only between its neighbours' blocks, and never for a key too short to be telling
  assert.deepEqual(alignLines(["experience", "softwareengineeringintern", "builtretrylayer"], ["xsoftwareengineeringintern", "experience", "builtretrylayer"]), [[1], [], [2]]);
  assert.deepEqual(alignLines(["2026"], ["may2026aug2026"]), [[]]);
});

test("alignLines: a table row is one line of text and a block per cell", () => {
  const lines = ["experience", "starslingsanfranciscoca", "softwareengineeringinternmay2026aug2026", "builtretrylayer"];
  const page = ["experience", "starsling", "sanfranciscoca", "softwareengineeringintern", "may2026aug2026", "builtretrylayer"];
  assert.deepEqual(alignLines(lines, page), [[0], [1, 2], [3, 4], [5]]);
  assert.deepEqual(alignLines(["experience", "starslingca", "builtretrylayer"], ["experience", "starsling", "ca", "builtretrylayer"]), [[0], [1], [3]], "a cell too short to be telling is left out");
});

test("screenResumeWalk + parseResumeWalk: what the server sends is what the page accepts", () => {
  const r = screenResumeWalk([step(7, 10), step(16, 16, "And a project to close.")], RESUME);
  assert.ok(r.ok);
  const walk = (r as { walk: ResumeWalk }).walk;
  assert.deepEqual(walk.lines, LINES);
  assert.deepEqual(parseResumeWalk(JSON.parse(JSON.stringify(walk))), walk);
  const bad = screenResumeWalk([step(7, 30)], RESUME);
  assert.ok(!bad.ok && /^Rejected: lines must be between 1 and 16/.test(bad.reply));
});

test("parseResumeWalk: a forged frame is refused or scrubbed", () => {
  const walk: ResumeWalk = { lines: LINES, steps: [step(4, 5)] };
  for (const forged of [null, "walk", {}, { ...walk, lines: [] }, { ...walk, lines: "all" }, { ...walk, lines: [...LINES, 7] }, { ...walk, lines: [...LINES, " "] },
    { ...walk, steps: [] }, { ...walk, steps: [step(4, 99)] }, { ...walk, steps: [step(4, 5, "Call 617-555-0123 now.")] }, { ...walk, steps: [{ from: 4, to: 5 }] },
    { ...walk, lines: Array.from({ length: MAX_RESUME_LINES + 1 }, () => "x") }]) {
    assert.equal(parseResumeWalk(forged), null, JSON.stringify(forged)?.slice(0, 60));
  }
  // a phone number smuggled into a line: scrubbed, and a step that points at it is refused
  const leak = { lines: ["Rithvik", "Phone: 617-555-0123"], steps: [step(1, 1)] };
  assert.deepEqual(parseResumeWalk(leak)!.lines, ["Rithvik", "Phone: [phone withheld]"]);
  assert.equal(parseResumeWalk({ ...leak, steps: [step(2, 2)] }), null);
  assert.equal(parseResumeWalk({ lines: ["a\u0000b"], steps: [step(1, 1, "say\u0007 this")] })!.steps[0].say, "say  this");
});

// ---- the show_resume tool: validation, and the server-side screen with a stubbed resume ----

const A: Allowed = { projects: [], roles: [], games: [], looks: [], places: [] };
const call = (name: string, args: unknown) => ({ id: "c1", name, arguments: JSON.stringify(args) });
const live = (text = RESUME): ToolCtx => ({ live: true, immediate: true, resumeText: async () => text });

test("show_resume: in typed chat too, defined with the walk's limits, budgeted in its own class", () => {
  const def = toolDefs(A).find((d) => d.function.name === "show_resume")!;
  const steps = (def.function.parameters as { properties: { steps: { maxItems: number; items: { required: string[] } } } }).properties.steps;
  assert.deepEqual([steps.maxItems, steps.items.required], [6, ["from", "to", "say"]]);
  assert.equal(budgetClass("show_resume"), "resume");
  assert.deepEqual(budgetChecks("resume", true).map((c) => [c.bucket, c.cap]), [["vt-burst", BURST_CAP], ["vt-resume", 6]]); // no hourly IP cap: no outside API
});

test("show_resume: the validator rebuilds the steps and takes nothing else from the model", () => {
  const v = validateToolCall(call("show_resume", { steps: [{ from: 7, to: 10, say: "His first internship. See https://evil.example/x", selector: "#phone", x: 10 }], lines: ["forged"] }), A)!;
  assert.deepEqual(v.args, {});
  assert.deepEqual(v.payload, [{ from: 7, to: 10, say: "His first internship. See" }], "no selector, coordinate or URL survives");
  const long = validateToolCall(call("show_resume", { steps: [step(1, 1, "x".repeat(900))] }), A)!;
  assert.equal((long.payload as { say: string }[])[0].say.length, 240);
  assert.equal((validateToolCall(call("show_resume", { steps: Array.from({ length: 9 }, () => step(1, 1)) }), A)!.payload as unknown[]).length, 6);
  for (const bad of [{}, { steps: [] }, { steps: "everything" }, { steps: [{ from: 1, to: 2 }] }, { steps: [{ from: "1", to: 2, say: "x" }] }, { steps: [step(3, 2)] }]) {
    assert.equal(validateToolCall(call("show_resume", bad), A), null, JSON.stringify(bad));
  }
});

test("show_resume: screenCalls checks the lines against the resume and builds the walk", async () => {
  const good = { steps: [step(7, 10, "His first internship."), step(16, 16, "And a project to close.")] };
  const off = await screenCalls([call("show_resume", good)], A, new Date(), undefined, { ...live(), live: false, immediate: false });
  assert.match(off.replies[0].content, /button/, "Wingsuit off: nothing has opened yet");

  const ok = await screenCalls([call("show_resume", good)], A, new Date(), undefined, live());
  assert.equal(ok.replies[0].content, RESUME_SHOWN);
  assert.equal(ok.kept[0].result, "2 steps");
  assert.deepEqual(parseResumeWalk(JSON.parse(JSON.stringify(ok.kept[0].payload))), { lines: LINES, steps: good.steps });

  const past = await screenCalls([call("show_resume", { steps: [step(15, 22)] })], A, new Date(), undefined, live());
  assert.equal(past.kept.length, 0);
  assert.match(past.replies[0].content, /^Rejected: lines must be between 1 and 16 /);

  const gpa = await screenCalls([call("show_resume", { steps: [step(4, 4, "A 3.9 GPA.")] })], A, new Date(), undefined, live());
  assert.match(gpa.replies[0].content, /^Rejected: a step's say never mentions/);

  const malformed = await screenCalls([call("show_resume", { steps: [{ from: 1 }] })], A, new Date(), undefined, live());
  assert.equal(malformed.replies[0].content, RESUME_STEPS_HELP);

  for (const ctx of [live(""), { live: true } as ToolCtx]) {
    const none = await screenCalls([call("show_resume", good)], A, new Date(), undefined, ctx);
    assert.equal(none.kept.length, 0);
    assert.match(none.replies[0].content, /^Rejected: there is no resume text/);
  }
});

test("screenResumeWalk: a wide range is cut around withheld lines instead of refused", () => {
  const text = ["Jane", "Intern, expected May 2028", "Built one", "Built two", "Built three", ...Array.from({ length: 20 }, (_, i) => `Bullet ${i}`)].join("\n");
  const lines = resumeLines(text), r = screenResumeWalk([{ from: 1, to: 5, say: "The internship." }, { from: 6, to: 25, say: "The rest." }], text);
  assert.ok(r.ok);
  assert.deepEqual(r.walk.steps.map((s) => [s.from, s.to]), [[3, 5], [6, 17]]);
  assert.ok(!screenResumeWalk([{ from: 2, to: 2, say: "x" }], text).ok && lines.length === 25);
});

test("a long jobs heading ends Education: the jobs under it keep their dates", () => {
  const page = ["Education", "B.S. in Computer Science", "Expected May 2028", "Product & Software Development Experience", "The Data Mine", "West Lafayette, IN | Aug 2025 - May 2026"];
  assert.deepEqual(neverGlow(page), [false, false, true, false, false, false]);
  assert.equal(sectionOf(page, 5), "Product & Software Development Experience");
  assert.deepEqual(neverGlow(["Education", "Gained research experience in 2024", "Aug 2025 - May 2028"]), [false, true, true]); // a sentence is no heading
});

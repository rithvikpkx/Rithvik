/** Resume walk: the pure half. The resume's text (the synced Google Doc, already redacted at sync) is scrubbed and cut
 *  into numbered lines once (resumeLines). The voice backend reads those numbers in its instructions, the server checks
 *  every step of a walk against the same lines (checkResumeSteps), and the page finds each line in the resume it shows
 *  (lineKey, alignLines), so a line the model names is the line that glows. The model never supplies a selector, a
 *  coordinate or any text of the resume. Pure (no "@/" imports) so node:test can load it. */
import { cleanSteps, MAX_WALK_STEPS, type CodeStep } from "./code.ts";
import { scrubPrivate } from "./profile.ts";

/** One narrated step: resume lines `from`..`to` (1-based, inclusive) and the sentence spoken while they glow. */
export type ResumeStep = CodeStep;
/** A whole walk, built by the server: every line of the resume (`lines[0]` is line 1) and the steps over them. */
export type ResumeWalk = { lines: string[]; steps: ResumeStep[] };

/** A step points at one thing (a heading, a role with its bullets, a project): never more lines than this. */
export const MAX_RESUME_RANGE = 12;
/** A resume is a page or two: more lines than this are not numbered (or walked). */
export const MAX_RESUME_LINES = 200;
/** Longer lines are cut: a line is a heading or a bullet, not a page. */
export const MAX_RESUME_LINE = 400;

/** What scrubPrivate leaves where a phone number or a graduation date stood. */
const WITHHELD = /\[(?:phone|graduation date) withheld\]/;
/** GPA is only ever given when a visitor asks for it outright (the backend's PRIVACY rule): never in a walk. Its bare
 *  form counts too ("3.74 / 4.00" on a line of its own, as the Doc writes it). */
const GPA = /\bg\.?p\.?a\b|\bgrade point|\b[0-4]\.\d{1,2}\s*(?:\/|out of)\s*4(?:\.0{1,2})?(?![\d.])/i;

/** True when `text` holds a phone number or a graduation date (anything scrubPrivate would remove). */
export const hasPrivate = (text: string): boolean => scrubPrivate(text) !== text;

// Graduation dates written with no "expected" or "graduation" (scrubPrivate's cue): "B.S. Computer Science  Aug 2025 -
// May 2029" under Education. Any date in the Education section, or on a line naming a degree, is one.
const YEAR = /\b(?:19|20)\d{2}\b/;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?|spring|summer|fall|autumn|winter";
const ONE_DATE = `(?:(?:${MONTH})\\s+|\\d{1,2}\\/)?(?:19|20)\\d{2}\\b`;
/** A date or a date range ("Aug 2025 – May 2029", "2025 - Present", "08/2025"), as one match. */
const DATES = new RegExp(`\\b${ONE_DATE}(?:\\s*(?:-|\u2013|\u2014|to|until)\\s*(?:present\\b|current\\b|now\\b|${ONE_DATE}))?`, "gi");
/** A degree named on the line: a year beside it is when it is (or was) earned. Institution names alone don't count
 *  (a research role at a university keeps its dates); inside the Education section every date counts anyway. */
const DEGREE = /\b(?:bachelor\w*|master'?s|doctorate|ph\.?\s?d|diploma|degree|class of)\b|\b[BM]\.\s?(?:S|A|Sc|Eng)\b|\bB\.?Sc\b|\b[BM][SA]\s+(?:in|of)\b/i;
const INSTITUTION = /\b(?:universit\w*|college|institute|school|academy)\b/i;
/** A spoken line that dates the degree ("he finishes his degree in 2029"), on top of scrubPrivate's cues. */
const DEGREE_CUE = "graduat\\w*|degree|diploma|bachelor\\w*|master'?s|studies|class of|senior year|final year";
const DEGREE_DATE = new RegExp(`\\b(?:${DEGREE_CUE})\\b[^.\\n]{0,40}?\\b(?:19|20)\\d{2}\\b|\\b(?:19|20)\\d{2}\\b[^.\\n]{0,30}?\\b(?:${DEGREE_CUE})\\b`, "i");

/** Which of `lines` (in reading order) sit in the Education section: from an "Education" heading to the next section
 *  heading. A capitalised line naming a school ("PURDUE UNIVERSITY") or a place ("WEST LAFAYETTE, IN") inside it is
 *  not a new section. */
export function educationLines(lines: readonly string[]): boolean[] {
  let edu = false;
  return lines.map((l) => {
    const name = l.toLowerCase().replace(/:$/, "").trim();
    if (isHeading(l) && (SECTIONS.has(name) || (!INSTITUTION.test(l) && !l.includes(",")))) { edu = /^education\b/.test(name); return false; }
    return edu;
  });
}

/** True when line `i` of `lines` dates a degree: a date in the Education section, or beside a degree's name. */
const datesDegree = (lines: readonly string[], edu: readonly boolean[], i: number) => YEAR.test(lines[i]) && (edu[i] || DEGREE.test(lines[i]));

/** Withholds the graduation dates scrubPrivate can't see (`datesDegree`): each date on such a line becomes the
 *  "[graduation date withheld]" marker, so the line is never pointed at. Idempotent. */
export function withholdDegreeDates(lines: readonly string[]): string[] {
  const edu = educationLines(lines);
  return lines.map((l, i) => (datesDegree(lines, edu, i) ? l.replace(DATES, "[graduation date withheld]").replace(new RegExp(YEAR, "g"), "[graduation date withheld]") : l));
}

/** Which page blocks (their text, in reading order) must never glow: a phone number, a graduation date (with or
 *  without an "expected"), or the GPA. The page shows the resume as written, so this is checked on what it shows. */
export function neverGlow(texts: readonly string[]): boolean[] {
  const edu = educationLines(texts);
  return texts.map((t, i) => hasPrivate(t) || GPA.test(t) || datesDegree(texts, edu, i));
}

/** The resume as the walk numbers it: private details scrubbed, then one entry per line that says something (blank
 *  lines and the Doc's ruled lines are skipped), with whitespace (its tab stops) collapsed. Line n of the prompt, of
 *  the server's checks and of the page is `lines[n - 1]`. */
export function resumeLines(text: string): string[] {
  const lines = scrubPrivate(text).replace(/\r\n?/g, "\n").split("\n")
    .map((l) => l.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l));
  return withholdDegreeDates(lines)
    .slice(0, MAX_RESUME_LINES)
    .map((l) => (l.length > MAX_RESUME_LINE ? `${l.slice(0, MAX_RESUME_LINE)}…` : l));
}

/** "  7|Software Engineering Intern" for each line: the resume as the voice backend reads it. */
export const numberResume = (lines: readonly string[]): string => lines.map((l, i) => `${String(i + 1).padStart(3)}|${l}`).join("\n");

/** Why these steps can't be walked over `lines`, as a fix-it sentence for the model, or null when they can: every range
 *  inside the resume and at most MAX_RESUME_RANGE lines, no line that had a private detail withheld or that carries the
 *  GPA (the glow would point at it), and no spoken line that carries a phone number, a graduation date or the GPA (a
 *  step in the Education section says no year at all). */
export function checkResumeSteps(steps: readonly ResumeStep[], lines: readonly string[]): string | null {
  const again = "and call show_resume once more";
  if (!lines.length) return "there is no resume text to walk through right now. Describe the resume in words instead.";
  if (!steps.length) return `give one to ${MAX_WALK_STEPS} steps ${again}.`;
  const edu = educationLines(lines);
  for (const [i, s] of steps.entries()) {
    const ok = Number.isInteger(s.from) && Number.isInteger(s.to) && 1 <= s.from && s.from <= s.to && s.to <= lines.length;
    if (!ok) return `lines must be between 1 and ${lines.length} of the numbered Resume in your instructions; fix step ${i + 1} ${again}.`;
    if (s.to - s.from >= MAX_RESUME_RANGE) return `a step points at one thing (a heading, a role, a bullet, a project), ${MAX_RESUME_RANGE} lines at most; narrow step ${i + 1} ${again}.`;
    for (let n = s.from; n <= s.to; n++) if (WITHHELD.test(lines[n - 1]) || GPA.test(lines[n - 1])) return `line ${n} holds a detail that is never shown or spoken; point step ${i + 1} at other lines ${again}.`;
    const inEdu = edu.slice(s.from - 1, s.to).some(Boolean);
    if (hasPrivate(s.say) || GPA.test(s.say) || DEGREE_DATE.test(s.say) || (inEdu && YEAR.test(s.say))) return `a step's say never mentions a phone number, a graduation date or the GPA; rewrite step ${i + 1} ${again}.`;
  }
  return null;
}

/** What a malformed show_resume call is told (the steps could not even be read). */
export const RESUME_STEPS_HELP = `Rejected: steps must be 1 to ${MAX_WALK_STEPS} objects, each with whole line numbers from and to (from first) taken from the numbered Resume in your instructions, and a spoken say sentence. Fix it and call show_resume once more, or describe the resume in words.`;
/** What a walk that passed is told: the page does the talking from here. */
export const RESUME_SHOWN = "Shown. The page narrates each step; say one short intro sentence only.";

/** A step cut to what may glow: the longest run of its lines without a withheld one or the GPA, at most
 *  MAX_RESUME_RANGE long. Models give whole sections, and refusing them one line at a time ran out of tries. A step with
 *  no such line, or past the resume's end, comes back as it was for checkResumeSteps to refuse. */
function fitStep(s: ResumeStep, lines: readonly string[]): ResumeStep {
  let best: [number, number] | null = null;
  for (let n = s.from, from = s.from; n <= Math.min(s.to, lines.length); n++) {
    if (WITHHELD.test(lines[n - 1]) || GPA.test(lines[n - 1])) { from = n + 1; continue; }
    if (!best || n - from > best[1] - best[0]) best = [from, n];
  }
  return best && s.from >= 1 && s.to <= lines.length ? { ...s, from: best[0], to: Math.min(best[1], best[0] + MAX_RESUME_RANGE - 1) } : s;
}

/** The server's screen of a show_resume call: the steps (already rebuilt by cleanSteps) against the current resume
 *  text. A walk for the page, or the rejection the model reads. */
export function screenResumeWalk(steps: readonly ResumeStep[], text: string): { ok: true; walk: ResumeWalk } | { ok: false; reply: string } {
  const lines = resumeLines(text), fit = steps.map((s) => fitStep(s, lines)), bad = checkResumeSteps(fit, lines);
  return bad ? { ok: false, reply: `Rejected: ${bad}` } : { ok: true, walk: { lines, steps: fit } };
}

const SECTIONS = new Set(["education", "experience", "work experience", "professional experience", "research", "research experience", "projects", "skills",
  "technical skills", "leadership", "activities", "involvement", "awards", "honors", "publications", "certifications", "coursework", "summary"]);
/** A longer name for a jobs section, every word capitalised ("Product & Software Development Experience"). Missed, the
 *  jobs under it read as Education and their dates as graduation dates. */
const JOBS = /^(?:(?:[A-Z][A-Za-z/-]*|&|and) ){1,6}Experience:?$/;
/** A section heading as resumes write them: a short line of words only, in capitals or one of the usual names. */
const isHeading = (l: string): boolean => JOBS.test(l) || l.length <= 40 && /^[A-Za-z][A-Za-z &/,-]*:?$/.test(l)
  && (SECTIONS.has(l.toLowerCase().replace(/:$/, "")) || (l === l.toUpperCase() && l.replace(/[^A-Z]/g, "").length >= 3));

/** The section line `n` sits in, for the caption strip ("Experience"): the nearest heading at or above it, in title
 *  case; "" when there is none. A label only: nothing is validated against it. */
export function sectionOf(lines: readonly string[], n: number): string {
  for (let i = Math.min(n, lines.length) - 1; i >= 0; i--) {
    if (isHeading(lines[i])) return lines[i].toLowerCase().replace(/:$/, "").replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  return "";
}

/** A line reduced to what survives any rendering of it: lower-case letters and digits only, so the text export's
 *  "* Built X" and the page's bullet "Built  X" compare equal. */
export const lineKey = (text: string): string => text.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** A key shorter than this is too common ("2026") to be looked for inside another one. */
const MIN_PART = 6;

/** Finds each resume line in the page's blocks (both as lineKey keys, in reading order): `out[i]` lists the blocks
 *  showing line i, none when the page doesn't show it. Equal keys are paired in order (a longest common subsequence,
 *  so a title that appears under two roles lands on the right one each time). A line left over is then looked for
 *  among the blocks between its neighbours': inside one (a paragraph the Doc breaks over two lines is one block on the
 *  page), or as several (a table row is one line of text and a block per cell). */
export function alignLines(lines: readonly string[], blocks: readonly string[]): number[][] {
  const n = lines.length, m = blocks.length, w = m + 1;
  const len = new Uint16Array((n + 1) * w); // len[i * w + j]: the longest pairing of lines i.. with blocks j..
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      len[i * w + j] = lines[i] && lines[i] === blocks[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
  }
  const one = new Array<number>(n).fill(-1); // the block paired with each line, or -1
  for (let i = 0, j = 0; i < n && j < m;) {
    if (lines[i] && lines[i] === blocks[j]) one[i++] = j++;
    else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  return one.map((j, i) => {
    if (j >= 0) return [j];
    const line = lines[i];
    if (line.length < MIN_PART) return [];
    let from = 0, to = m; // the blocks between the nearest paired lines above and below
    for (let k = i - 1; k >= 0; k--) if (one[k] >= 0) { from = one[k] + 1; break; }
    for (let k = i + 1; k < n; k++) if (one[k] >= 0) { to = one[k]; break; }
    const gap = Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
    const holder = gap.find((b) => blocks[b].includes(line));
    return holder !== undefined ? [holder] : gap.filter((b) => blocks[b].length >= MIN_PART && line.includes(blocks[b]));
  });
}

/** Rebuilds a walk that crossed the network (the page trusts no frame): the lines re-capped and scrubbed again, the
 *  steps re-cleaned and re-checked against them. Null when anything is off. */
export function parseResumeWalk(raw: unknown): ResumeWalk | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.lines) || !r.lines.length || r.lines.length > MAX_RESUME_LINES) return null;
  if (!r.lines.every((l) => typeof l === "string" && l.trim() !== "" && l.length <= MAX_RESUME_LINE + 1)) return null;
  // a line the server already marked is left alone (scrubbing its marker again could eat the words after it)
  // and the degree dates withheld again (a no-op on the server's lines)
  const lines = withholdDegreeDates((r.lines as string[]).map((l) => (WITHHELD.test(l) ? l : scrubPrivate(l)).replace(/[\u0000-\u001f\u007f]/g, " ")));
  // steps arrive already cleaned by the server; here they only lose control characters and are re-capped
  const steps = cleanSteps(r.steps, (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : ""));
  return steps && !checkResumeSteps(steps, lines) ? { lines, steps } : null;
}

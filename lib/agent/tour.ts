/** Showrunner tours: the stops of a narrated walk through the site, built from Content with no model call, so a tour
 *  costs nothing and can't invent a fact. Each stop is one action on the page (scroll to a section, open or close a
 *  case sheet or the resume) and one short line that the live voice speaks (or typed chat captions).
 *  components/site/agent/tour.ts runs the stops through the narration sequencer. Pure (relative imports only) so
 *  node:test can load it. */
import type { Content, ContentProject } from "../content/types.ts";
import { sayContent } from "../voice-say.ts";

export const TOUR_KINDS = ["quick", "engineer", "recruiter"] as const;
export type TourKind = (typeof TOUR_KINDS)[number];
/** What tour_control (and the HUD) can do to a running tour: the narration driver's controls. */
export const TOUR_CONTROLS = ["pause", "resume", "next", "back", "stop"] as const;
/** start_tour's reply when the tour started at once (voice, cursor mode): the site speaks the stops, the model adds
 *  nothing (it would otherwise narrate over the first line). */
export const TOUR_STARTED = "Started: the site narrates it. Say only 'Here we go.'";
export type TourAction = "section" | "case" | "close-case" | "resume" | "close-resume";
/** One stop: what happens on the page, what the HUD calls it, and the line said over it. `target` is a section id
 *  (top, work, project-<slug>, experience-<slug>, …) for "section" and a project slug for "case". */
export type TourStep = { action: TourAction; target?: string; label: string; line: string };

/** A spoken line never runs longer than this many words. */
export const MAX_LINE_WORDS = 30;

/** True for a known tour kind. */
export const isTourKind = (v: unknown): v is TourKind => typeof v === "string" && (TOUR_KINDS as readonly string[]).includes(v);

/** A sentence that mentions a GPA or graduation timing: dropped from any line, whatever the content says. Covers
 *  "graduating", "grad", "class of", an apostrophe year ("Purdue '28", the usual shorthand for a graduation year),
 *  "expected May 2028" and a grade like "3.9/4.0". */
const PRIVATE = /\bGPA\b|\bgraduat|\bgrad\b|\bclass of\b|['‘’]\d\d\b|\bexpected\b[^.!?]{0,20}\b(?:19|20)\d\d\b|\b[0-4]\.\d{1,2}\s*\/\s*4(?:\.0+)?\b/i; // \b: "Undergraduate Researcher" is fine

/** Reads well aloud: "CS + Math @ Purdue" becomes "CS and Math at Purdue". */
const speakable = (s: string) => s.replace(/\s\+\s/g, " and ").replace(/\s@\s/g, " at ");

/** Ends a fragment with a full stop unless it already ends a sentence. */
const stop = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

/** "a, b and c". */
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The spoken line from its parts: made safe for <say>, private sentences out, made speakable, whole parts kept while
 *  they fit in MAX_LINE_WORDS (a first part that is too long on its own is cut at the limit). */
export function tourLine(...parts: (string | false | undefined)[]): string {
  const kept: string[] = [];
  let words = 0;
  for (const raw of parts) {
    // sanitised before counting: sayContent turns "<b>" into spaces, which would add words after the count
    const p = sayContent(raw || "").split(/(?<=[.!?])\s+/).filter((s) => s.trim() && !PRIVATE.test(s)).join(" ").trim();
    if (!p) continue;
    const w = p.split(/\s+/);
    if (words + w.length > MAX_LINE_WORDS) {
      if (!kept.length) kept.push(stop(speakable(w.slice(0, MAX_LINE_WORDS).join(" ")).replace(/[,;:\s]+$/, ""))); // nothing fits whole: cut it
      break;
    }
    kept.push(stop(speakable(p)));
    words += w.length;
  }
  return sayContent(kept.join(" "));
}

/** The project a line names, focus first when it is a real slug or title. */
function ordered(c: Content, focus?: string): ContentProject[] {
  const f = focus?.trim().toLowerCase();
  const hit = f ? c.projects.find((p) => p.slug === f || p.title.toLowerCase() === f) : undefined;
  return hit ? [hit, ...c.projects.filter((p) => p !== hit)] : c.projects;
}

/** The opening stop every tour shares. */
const opening = (c: Content, extra?: string): TourStep =>
  ({ action: "section", target: "top", label: "Top", line: tourLine(`Meet ${c.name}`, c.role, extra ?? c.line) });

/** The stops of a `kind` tour over `c`. quick: about 60 seconds over six stops; engineer: three projects in depth (the
 *  `focus` project first) with their stacks; recruiter: roles, the resume and the numbers. Stops whose content is
 *  missing are left out. Never reads education.grad, and drops any sentence about a GPA or graduation. */
export function buildTour(c: Content, kind: TourKind, focus?: string): TourStep[] {
  const steps: (TourStep | false | undefined)[] = [];
  const first = c.first || c.name;
  if (kind === "quick") {
    const p = c.projects[0], r = c.experience[0];
    steps.push(
      opening(c),
      p && { action: "case", target: p.slug, label: "Work", line: tourLine(`Here's ${p.title}`, p.headline, p.ctx) },
      p && { action: "close-case", label: "Work", line: tourLine(`That's one of ${c.projects.length} projects in Work`) },
      r && { action: "section", target: "experience", label: "Experience", line: tourLine(`Most recently: ${r.role} at ${r.org}`, r.desc[0]) },
      { action: "section", target: "about", label: "About", line: tourLine(`These days ${first} is building ${c.now.building}${c.now.researching ? ` and researching ${c.now.researching}` : ""}`) },
      { action: "section", target: "contact", label: "Contact", line: tourLine("That's the tour", `Ask me anything about ${first}'s work, or reach out from Contact`) },
    );
  } else if (kind === "engineer") {
    const ps = ordered(c, focus).slice(0, 3);
    const code = ps.find((p) => p.links.GitHub) ?? ps[0]; // the closing invites a code walk: name one with a repo
    const stack = Object.values(c.stack).slice(0, 3).flatMap((v) => v.slice(0, 3));
    steps.push(
      opening(c),
      ...ps.map((p): TourStep => ({ action: "case", target: p.slug, label: p.title, line: tourLine(`${p.title}: ${p.headline}`, p.ctx, p.tags.length > 0 && `Key tools: ${list(p.tags.slice(0, 3))}`) })),
      ps.length > 0 && { action: "close-case", label: "Work", line: tourLine(c.projects.length > ps.length ? `The other ${c.projects.length - ps.length} projects are in Work` : "That's all of them") },
      stack.length > 0 && { action: "section", target: "about", label: "Stack", line: tourLine(`${first}'s toolkit: ${list(stack)}`) },
      { action: "section", target: "contact", label: "Contact", line: tourLine("That's the engineer's tour", code ? `Ask how ${code.title} works and I'll walk you through the code` : "Ask me how anything here works") },
    );
  } else {
    const nums = c.numbers.filter(([v, l]) => !PRIVATE.test(`${v} ${l}`)).slice(0, 3).map(([v, l]) => `${v} ${l}`);
    steps.push(
      opening(c, c.status),
      ...c.experience.slice(0, 2).map((r): TourStep => ({ action: "section", target: `experience-${r.slug}`, label: r.org, line: tourLine(`${r.role} at ${r.org}`, r.desc[0]) })),
      { action: "resume", label: "Resume", line: tourLine("Here's the resume, everything on one page") },
      { action: "close-resume", label: "Numbers", line: tourLine(nums.length ? `By the numbers: ${list(nums)}` : `${c.projects.length} projects and ${c.experience.length} roles so far`) },
      { action: "section", target: "contact", label: "Contact", line: tourLine("That's the short version", `The contact section reaches ${first} directly, and I can answer anything else`) },
    );
  }
  return steps.filter((s): s is TourStep => !!s && !!s.line);
}

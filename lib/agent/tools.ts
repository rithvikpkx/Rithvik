/** The agent's tools: OpenAI function definitions plus server-side validation of every call.
 *  The model only ever names things (a slug, a section id, a game id); each name is checked
 *  against content/registry here and anything unknown is dropped. No tool takes or returns a
 *  URL. Pure (no "@/" imports) so node:test can load it. */
import type { ToolCall, ToolDef } from "../openai.ts";
import { calendarTools, runCalendarTool } from "../calendar/tools.ts";
import { validateMeeting } from "./meeting.ts";
import { ARTIFACT_TYPES, MAX_COLS, MAX_HTML, MAX_POINTS, MAX_ROWS, MAX_SERIES, MAX_TEXT, parseArtifact, type ArtifactSpec } from "./artifacts.ts";
import { WINDOWS } from "./context.ts";
import { CONTROLS, needsClick, operateError, validateOperate } from "./controls.ts";
import { MAX_SHOW, SHOW_KINDS, SHOW_STARTED, parseItems, type ShowItem } from "./show-each.ts";
import { TOUR_CONTROLS, TOUR_KINDS, TOUR_STARTED, isTourKind } from "./tour.ts";
import { EDGE_LABELS, MAX_ARROWS, MAX_BOXES, MAX_LABEL, MAX_SAY, MAX_TITLE, MIN_BOXES, NODE_KINDS, groundDiagram, groundingRefusal, parseDiagram, type Diagram } from "./diagram.ts";
import { clampMeter, cleanNames, xrayReply, type XrayNames } from "./xray.ts";
import type { Meter } from "./session-meter.ts";
import { checkSteps, cleanSteps, langOf, okPath, viewEnd, viewWindow, MAX_SAY as MAX_CODE_SAY, MAX_WALK_STEPS, type CodeStep, type CodeWalk } from "./code.ts";
import { MAX_RESUME_RANGE, RESUME_SHOWN, RESUME_STEPS_HELP, screenResumeWalk, type ResumeStep } from "./resume-walk.ts";
import { findRepo, okRepoName, type RepoEntry } from "./repos.ts";

// The window names live with page awareness (context.ts), so the browser's page feed can allow-list them too.
export { WINDOWS };

/** Whole-page sections every design carries (plus project-<slug> / experience-<slug>). */
export const SECTION_IDS = ["top", "work", "experience", "about", "play", "questions", "contact"];
/** At most this many model steps (completion → tools → completion …) per turn. */
export const MAX_STEPS = 4; // the last one answers (no tools)
export const READ_STEPS = 2; // steps that only read code don't count, up to this many: file list + two files used to leave none to show them
/** At most this many side-effect tools per step; extras are dropped. */
export const MAX_SIDE_EFFECTS = 2;
/** Read-only calendar tools: the server runs them inside the step loop; the visitor is never asked. */
const CALENDAR = new Set(["check_availability", "suggest_times"]);
const CALENDAR_KEYS = new Set(["startISO", "fromISO", "days", "durationMin", "count", "visitorTz"]);
export const WINDOW_ACTIONS = ["open", "close", "move", "front", "dock"] as const;
export const SPOTS = ["left", "right", "center", "top-left", "top-right", "bottom-left", "bottom-right"] as const;
export const SIZES = ["small", "medium", "large", "full"] as const;
/** At most this many artifacts per step; extras are rejected. */
const MAX_ARTIFACTS = 1;
/** At most this many calendar lookups per step; extras are rejected. */
const MAX_CALENDAR = 4;
const SIDE_EFFECTS = new Set(["open_project", "show_section", "open_resume", "start_game", "switch_design", "draft_email", "request_meeting", "open_recruiter_mode", "exit_recruiter_mode", "operate", "start_tour", "show_each", "show_code", "show_resume", "use_site"]);
/** Waits for the visitor's click however it was asked for: sending a meeting request, erasing their drawing, a download. */
const needsButton = (v: { name: string; args: Record<string, string> }) => v.name === "request_meeting" || (v.name === "operate" && needsClick(v.args));
/** arrange_window opening or closing a window is a side effect (counted against the per-step cap, a button when Wingsuit
 *  is off); moving, resizing or raising one is layout and always applies at once. */
const isWindowToggle = (v: { name: string; args: Record<string, string> }) => v.name === "arrange_window" && (v.args.action === "open" || v.args.action === "close");
/** Stands in for the real session id when validating a meeting request's fields; the id is checked again at send time. */
const NO_SESSION = "00000000-0000-4000-8000-000000000000";

/** What tool arguments may name, built from the published content + registry for this turn. */
export type Allowed = {
  projects: { slug: string; title: string }[];
  roles: string[]; // experience slugs
  games: { id: string; name: string }[];
  looks: { id: string; name: string }[]; // design ids + palette slugs
  places: { key: string; city: string; tz: string }[];
  repos?: RepoEntry[]; // his public GitHub repos (read_code, show_code), each featured on the site or GitHub-only
  reposPartial?: boolean; // GitHub couldn't list his repos this turn: `repos` holds only the featured ones
  songs?: number; // records in the Play deck's crate (operate records track)
  subjects?: string[]; // what the whiteboard may sketch (draw_diagram): project-<slug>, experience-<slug>, repo-<name>, site, rag
};

/** `artifact` is set only for render_artifact: the rebuilt spec the route sends as an `artifact` frame (no tool row).
 *  `payload` is the same idea for other structured results (a code walk, a diagram, an x-ray): args stay flat strings
 *  for the tool row, and the server-built structure rides here. It crosses the network as JSON, so the page rebuilds it
 *  through the feature's own parser before use (as it does parseArtifact); voice mode hands it to runTool. */
export type ValidCall = { id: string; name: string; args: Record<string, string>; result?: string; artifact?: ArtifactSpec; payload?: unknown };

/** Voice-only tools: toolDefs adds their definitions only with { live: true } (the voice route), and screenCalls refuses
 *  them unless ctx.live. A voice-only feature adds its name here and its definition in toolDefs' live list. */
export const LIVE_ONLY: ReadonlySet<string> = new Set<string>(["set_copilot", "draw_diagram", "show_xray"]);

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolDef => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } },
});
const enumOf = (values: string[], description: string) => ({ type: "string", enum: values, description });
/** The repo argument of read_code and show_code: the allowed names, or a plain string when there are none. */
const repoArg = (a: Allowed) => a.repos?.length && !a.reposPartial
  ? enumOf(a.repos.map((r) => r.name), "One of his public GitHub repos; your instructions say which are featured on the site and which are only on GitHub")
  : { type: "string", description: "Repository" };

/** A repo argument as a repo name: its listed spelling. When GitHub couldn't list his repos this turn, any well-formed
 *  name goes through rather than refusing every GitHub-only repo; readFile and readCode still only read a repo whose
 *  own metadata says it is public and his (github.ts publicMeta). */
const repoName = (a: Allowed, named: string): string | undefined =>
  findRepo(a.repos, named)?.name ?? (a.reposPartial && okRepoName(named) ? named : undefined);

/** A walk proposed while Wingsuit is off. */
const WALK_BUTTON = "Offered as a button under your answer; nothing has opened yet. Tell the visitor to press it.";

/** Function definitions for this turn. Enums carry the valid names so the model rarely guesses. `live` (voice mode's
 *  backend only, never /api/chat) adds the voice-only tools in LIVE_ONLY. */
export function toolDefs(a: Allowed, opts: { live?: boolean } = {}): ToolDef[] {
  const sections = [...SECTION_IDS, ...a.projects.map((p) => `project-${p.slug}`), ...a.roles.map((r) => `experience-${r}`)];
  const live: ToolDef[] = opts.live ? [
    // voice-only definitions go here (each name also in LIVE_ONLY)
    fn("set_copilot", "Turn your occasional unprompted remarks (co-pilot offers, like explaining what the visitor highlighted) off when the visitor says stop commenting or similar, or back on when they ask.", { state: enumOf(["on", "off"], "on or off") }, ["state"]),
    fn("draw_diagram", "Sketch how one of Rithvik's projects or roles, one of his public GitHub repos that isn't on the site (repo-<name>), this site (site) or you yourself (rag) fit together, on the Play window's whiteboard: boxes appear one by one as each box's say line is spoken. Only for those subjects, never anything else (another company's system, a flowchart for the visitor, a picture). Label boxes only with parts named in the Profile or in code you read with read_code; generic words like client, server, database or API are fine, but at least half the boxes must name something specific to the subject. You give a labelled graph only; the page lays it out and draws it.", {
      subject: enumOf(a.subjects ?? [], "What to sketch"),
      title: { type: "string", description: `Max ${MAX_TITLE} chars` },
      nodes: { type: "array", minItems: MIN_BOXES, maxItems: MAX_BOXES, items: { type: "object", properties: {
        id: { type: "string", description: "Short id: lowercase letters, digits, - or _" },
        label: { type: "string", description: `Max ${MAX_LABEL} chars, 4 words` },
        kind: enumOf([...NODE_KINDS], "What the box is; optional"),
        say: { type: "string", description: `Spoken as the box appears, max ${MAX_SAY} chars, plain speech` },
      }, required: ["id", "label"], additionalProperties: false } },
      edges: { type: "array", maxItems: MAX_ARROWS, items: { type: "object", properties: {
        from: { type: "string" }, to: { type: "string" }, label: enumOf([...EDGE_LABELS], "Optional"),
      }, required: ["from", "to"], additionalProperties: false } },
    }, ["subject", "title", "nodes", "edges"]),
    fn("show_xray", "X-ray: show how you (RAG) work. Draws your own pipeline on the whiteboard (a card on phones) with this conversation's live numbers: time live, tool calls, typical reply gap, estimated cost, and the models' names. Use it for \"how do you work?\", \"what powers you?\" or \"what model are you?\". You supply nothing: the page measures, the server writes the result.", {}),
  ] : [];
  return [
    fn("open_project", "Open a project's case sheet on the page.", { slug: enumOf(a.projects.map((p) => p.slug), "Project slug") }, ["slug"]),
    fn("show_section", "Scroll the page to a section.", { id: enumOf(sections, "Section id") }, ["id"]),
    fn("open_resume", "Open Rithvik's resume. For \"how do I open it\" or \"where is it\", call use_site instead: it points at the button."),
    fn("start_game", "Open one of the site's mini games.", { id: enumOf(a.games.map((g) => g.id), "Game id") }, ["id"]),
    fn("switch_design", "Switch the site's visual design or colour palette.", { id: enumOf(a.looks.map((l) => l.id), "Design id or palette slug") }, ["id"]),
    fn("draft_email", "Open the email composer to Rithvik, prefilled. It never sends; the visitor reviews and sends.", {
      subject: { type: "string", description: "Short subject line" },
      body: { type: "string", description: "Draft message body, written as the visitor" },
    }, ["subject", "body"]),
    fn("read_code", `Read Rithvik's public GitHub code to answer how one of his projects or public repos works: its architecture, stack, structure or a specific function. With a repo and no path you get its README and file list; with a path, that file. With no repo, a list of his public repos and where each lives. Read the README first, then at most one or two files that matter. Cite what you read ("in BoilerFrame's app.py…"); never invent code. A repo that is only on his GitHub is not one of the site's projects: say so when you talk about it, and never present it as a featured project.`, {
      ...(a.repos?.length ? { repo: repoArg(a) } : {}),
      path: { type: "string", description: "A file path inside the repo, from its file list (optional)" },
      start: { type: "integer", minimum: 1, description: "First line to read, for the next part of a long file (optional)" },
    }),
    fn("show_code", "Open a code window on one file from Rithvik's GitHub and walk the visitor through it: each step's lines glow in turn while the page itself says that step's `say`. Use it when they ask how something works in the code or to see the code. Read the file with read_code first and take every line number from that reading. `say` is plain spoken words about what those lines do; never code, symbols or line numbers read aloud.", {
      repo: repoArg(a),
      path: { type: "string", description: "File path inside the repo" },
      steps: { type: "array", minItems: 1, maxItems: MAX_WALK_STEPS, description: "The ranges to walk through, in order", items: { type: "object", properties: {
        from: { type: "integer", minimum: 1, description: "First line of the range" },
        to: { type: "integer", minimum: 1, description: "Last line of the range (at most 60 lines)" },
        say: { type: "string", description: `One or two spoken sentences, max ${MAX_CODE_SAY} chars` },
      }, required: ["from", "to", "say"], additionalProperties: false } },
    }, ["repo", "path", "steps"]),
    fn("show_resume", "Open Rithvik's resume and walk the visitor through it: each step's lines glow in turn while the page itself says that step's `say`. Use it for \"walk me through his resume\", \"what should I notice on the resume?\" or a question about one line or section of it (then one or two steps). Take every line number from the numbered Resume in your instructions, and point each step at one thing: a section heading, a role, a bullet, a project line. `say` is plain spoken words on why those lines matter; never the line read out word for word, and never a line number, phone number, graduation date or GPA.", {
      steps: { type: "array", minItems: 1, maxItems: MAX_WALK_STEPS, description: "The parts of the resume to point at, in order", items: { type: "object", properties: {
        from: { type: "integer", minimum: 1, description: "First resume line of the part" },
        to: { type: "integer", minimum: 1, description: `Last resume line of the part (at most ${MAX_RESUME_RANGE} lines)` },
        say: { type: "string", description: `One or two spoken sentences, max ${MAX_CODE_SAY} chars` },
      }, required: ["from", "to", "say"], additionalProperties: false } },
    }, ["steps"]),
    fn("remember_visitor", "Save what the visitor has told you about themselves so Rithvik can follow up and you can greet them by name next time. Call it as soon as they share any of: their name, email, company, role, what kind of visitor they are, or a job posting (a link or its text). Only what they actually said; never guess.", {
      name: { type: "string", description: "Their name, as they gave it" },
      email: { type: "string", description: "Their email, exactly as they gave it" },
      company: { type: "string", description: "Their company or school" },
      role: { type: "string", description: "Their job title or the role they're hiring for" },
      kind: enumOf(["recruiter", "engineer", "student", "founder", "other"], "What kind of visitor they said they are"),
      job: { type: "string", description: "A job posting they shared: its link or its text" },
    }),
    fn("forget_me", "Forget this visitor: erase the conversation memory you keep between visits and the details they shared about themselves, and stop remembering them on this browser. Call it only when they clearly ask you to forget them or not to remember them.", {}),
    fn("open_recruiter_mode", `Switch to recruiter mode: a minimal, content-first page with the resume, experience, projects and an email form all open. Offer it when the visitor says they are a recruiter, hiring manager or hiring, or asks for just the essentials. Ask first and call it only after the visitor says yes: the page switches over and the conversation carries on there.`, {}),
    fn("exit_recruiter_mode", `Leave recruiter mode and go back to the full site (the designs, the toys, the case sheets), when the visitor is in recruiter mode (Page context says so) and asks to exit it, leave it or go back to the normal or full site. The page switches back and the conversation carries on there.`, {}),
    fn("arrange_window", "Open, close, move, resize or bring forward one of the site's floating windows: chat (this conversation, floated as a window), email (the composer), resume, play (the games), project (the open project; open one with open_project). Use it when the visitor asks to open, close, move, resize, tile or arrange windows, e.g. resume on the left and chat on the right.", {
      window: enumOf([...WINDOWS], "Which window"),
      action: enumOf([...WINDOW_ACTIONS], "open (also places it), close, move (and/or resize), front, or dock (chat only: back to its place at the bottom)"),
      spot: enumOf([...SPOTS], "Where on screen; optional"),
      size: enumOf([...SIZES], "How big; optional"),
    }, ["window", "action"]),
    fn("operate", "Operate an interactive part of the site: Darkroom (photo effects), the record player, the games, the artboard, the open project window, performance mode. Targets, actions and args are in SITE CONTROLS; use exactly those names. Clearing the artboard and exports are always a button the visitor clicks.", {
      target: enumOf(Object.keys(CONTROLS), "What to operate"),
      action: { type: "string", description: "One of that target's actions (SITE CONTROLS)" },
      args: { type: "object", description: "That action's arguments (SITE CONTROLS); omit when it takes none" },
    }, ["target", "action"]),
    fn("use_site", "Work the page for the visitor with Wingsuit, which sees every button, link, slider, switch and field on it. Use it for (1) several things in one request (\"play a record and turn the volume down\"), (2) any control the other tools don't cover, (3) showing where something is (\"how do I open his resume?\": it outlines the button), (4) highlighting words on the page or resume, (5) \"undo that\": with that as the goal it takes back the last thing done on the page, whichever tool did it. For one plain action another tool covers, use that tool. It never sends or signs in: it waits for the visitor there. The result says what really happened and what is on screen now.", {
      goal: { type: "string", description: "What to do, in one plain sentence with every step, in order. Spell out what \"it\" or \"that\" means." },
    }, ["goal"]),
    fn("local_time", "Current local time in one of Rithvik's places.", { place: enumOf(a.places.map((p) => p.city), "City") }, ["place"]),
    fn("render_artifact", `Show the visitor a small chart or table of facts that are in the Profile or Records, drawn by the site from your data. Use only when a visual genuinely beats prose: a timeline of roles, a comparison of projects, skills by area, a few headline stats. Never invent numbers or dates; if the facts aren't there, answer in text. It renders at once and nothing needs confirming. Limits: up to ${MAX_POINTS} points, ${MAX_SERIES} series, ${MAX_ROWS} rows x ${MAX_COLS} columns, text up to ${MAX_TEXT} chars, finite numbers, no links or markup. data shape by type: bar|line|area {labels:[..], series:[{name, values:[numbers, one per label]}]}; donut {slices:[{label, value}]} (up to 8); timeline {items:[{label, start:"2024" or "2024-06", end?:"2025-01" or "present", note?}]}; table {columns:[..], rows:[[cells..]]}; stats {items:[{label, value, note?}]} (up to 8); graph {nodes:[{id,label,group?}], edges:[{from,to}]}; html {html:"<markup>", height: px 120-640} — your own custom visual (see html below).
html: for "make a visual / infographic / summary card / something cool", design a polished, self-contained visual: HTML with one inline <style> block and inline SVG, ~600px wide and responsive (flex/grid, wraps). Theme colours are CSS variables: var(--fg) text, var(--muted) secondary, var(--accent) highlight, var(--line) hairlines, var(--bg) background; mix them with color-mix() and gradients. CSS animations and transitions are welcome (subtle: fade/slide in, growing bars, a glowing timeline). NOT allowed and stripped: scripts, event handlers, links, images, iframes, forms, external fonts or any URL. Every fact, number and date must come from the Profile or Records. Keep it under ${MAX_HTML} characters.`, {
      type: enumOf([...ARTIFACT_TYPES], "Chart form"),
      title: { type: "string", description: "A few words naming what is shown" },
      unit: { type: "string", description: "Optional unit for numbers, like % or ms" },
      data: { type: "object", description: "Shape depends on type (see tool description)" },
    }, ["type", "title", "data"]),
    ...(calendarTools as unknown as ToolDef[]),
    fn("request_meeting", "Prepare a meeting or interview request to Rithvik from what the visitor told you. It is NOT sent: the visitor sees a button listing the details and sends it by clicking.", {
      name: { type: "string", description: "Visitor's name" },
      email: { type: "string", description: "Visitor's email, exactly as they gave it" },
      company: { type: "string", description: "Visitor's company or school" },
      role: { type: "string", description: "Visitor's role or the role being discussed" },
      times: { type: "array", items: { type: "string" }, maxItems: 5, description: "1-5 proposed times, each with a date and time, ideally checked free" },
      notes: { type: "string", description: "Anything else the visitor wants Rithvik to know" },
    }, ["name", "email", "times"]),
    fn("start_tour", "Start a narrated tour of the site when the visitor asks for a tour, a walkthrough or the highlights: the page scrolls and opens things while the site itself speaks (or captions) each stop. quick: the 60-second overview; engineer: projects in depth with their stacks; recruiter: roles, the resume and the numbers; full: the in-depth tour, the highlights plus everything you (RAG) can do, some of it shown live (for \"the full tour\", \"show me everything\" or \"what can you do?\"). Never narrate the stops yourself.", {
      kind: enumOf([...TOUR_KINDS], "Which tour"), focus: enumOf(a.projects.map((p) => p.slug), "Optional project to centre an engineer tour on"),
    }, ["kind"]),
    fn("show_each", "Show several looks (designs), projects or roles one by one: the page opens each in turn and itself speaks (or captions) a line over it, waiting for the line before moving on. Use it for \"show me all the themes\", \"go through his projects\", \"click through each one\", or any request to see three or more of them. Never call switch_design, open_project, show_section or operate case next in a row for that.", {
      what: enumOf([...SHOW_KINDS], "What to show"),
      items: { type: "array", maxItems: MAX_SHOW, description: "Only some of them, in order; leave out for all", items: { type: "object", properties: {
        id: { type: "string", description: "Design id, project slug or experience slug" },
        say: { type: "string", description: "The spoken line over it, one plain sentence; leave out for the site's own line" },
      }, required: ["id"], additionalProperties: false } },
    }, ["what"]),
    fn("tour_control", "Pause, resume, skip forward or back, or stop whatever is being walked through (a tour, the resume, code, a sketch, things shown one by one) when the visitor asks.", { action: enumOf([...TOUR_CONTROLS], "What to do") }, ["action"]),
    ...live,
  ];
}

/** Plain text for the composer: control chars and URLs removed (the model never supplies links). */
function plain(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\b(?:https?|javascript|data):\S*/gi, "")
    .trim()
    .slice(0, max);
}

/** Runs the same checks the send path uses (meeting.ts) over model-supplied fields; notes lose URLs like draft_email's. */
function checkMeeting(raw: Record<string, unknown>): ReturnType<typeof validateMeeting> {
  const s = (v: unknown) => (typeof v === "string" ? v : undefined);
  const times = Array.isArray(raw.times) ? raw.times.filter((t): t is string => typeof t === "string") : [];
  // The card is read by a person: each time states its own zone, so ISO strings are bounced back to the model.
  if (times.some((t) => /^\d{4}-\d\d-\d\dT/.test(t.trim()))) return { ok: false, error: 'Write each time as readable text with its zone, like "Tue Nov 10, 10:00 AM PT", not an ISO string.' };
  return validateMeeting({
    name: s(raw.name) ?? "", email: s(raw.email) ?? "", company: s(raw.company), role: s(raw.role), times,
    notes: plain(raw.notes, 2000) || undefined,
    sessionId: NO_SESSION,
  });
}

/** Why a request_meeting call was refused, worded for the model to relay; "" for any other cause. */
function meetingError(args: string): string {
  try {
    const raw = JSON.parse(args || "{}");
    const m = checkMeeting(raw && typeof raw === "object" ? raw : {});
    return m.ok ? "" : m.error;
  } catch {
    return "";
  }
}

/** Why an operate call was refused (controls.ts words it so the model can fix it); "" for malformed JSON. */
function controlError(args: string, a: Allowed): string {
  try { return operateError(JSON.parse(args || "{}"), a); } catch { return ""; }
}

/** Why a render_artifact call was refused, worded for the model to fix and retry; "" when it parses. */
function artifactError(args: string): string {
  const p = parseArtifact(args.trim() ? args : "{}");
  return p.ok ? "" : p.error;
}

/** Why a draw_diagram call was refused, worded for the model to fix; "" when it parses. */
function diagramError(args: string, a: Allowed): string {
  const p = parseDiagram(args.trim() ? args : "{}", a.subjects ?? []);
  return p.ok ? "" : p.error;
}

/** "7:42 PM EST" in `tz` at `now`. */
export function localTime(tz: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", weekday: "short", timeZone: tz, timeZoneName: "short" }).format(now);
  } catch {
    return "time unavailable";
  }
}

/** Checks one call's arguments against `a`; null when the tool or any argument is unknown. */
export function validateToolCall(call: ToolCall, a: Allowed, now = new Date()): ValidCall | null {
  let raw: Record<string, unknown>;
  try {
    raw = call.arguments.trim() ? JSON.parse(call.arguments) : {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  } catch {
    return null;
  }
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim().toLowerCase() : "");
  const id = call.id;
  switch (call.name) {
    case "use_site": { const goal = plain(raw.goal, 500); return goal ? { id, name: call.name, args: { goal } } : null; }
    case "open_project": {
      const p = a.projects.find((x) => x.slug === s("slug") || x.title.toLowerCase() === s("slug"));
      return p ? { id, name: call.name, args: { slug: p.slug } } : null;
    }
    case "show_section": {
      const v = s("id");
      const ok = SECTION_IDS.includes(v)
        || (v.startsWith("project-") && a.projects.some((p) => `project-${p.slug}` === v))
        || (v.startsWith("experience-") && a.roles.some((r) => `experience-${r}` === v));
      return ok ? { id, name: call.name, args: { id: v } } : null;
    }
    case "read_code": {
      const named = typeof raw.repo === "string" ? raw.repo.trim() : "";
      const path = typeof raw.path === "string" ? raw.path.trim().replace(/^\/+/, "") : "";
      // his repos by their own spelling (GitHub names are case-insensitive per owner); see repoName for a partial list
      const repo = named ? repoName(a, named) : "";
      if (repo === undefined) return null;
      if (path && (!repo || !okPath(path))) return null;
      const start = path && Number.isInteger(raw.start) && (raw.start as number) > 1 ? Math.min(raw.start as number, 1_000_000) : 0; // 0 = from the top
      return { id, name: call.name, args: { ...(repo ? { repo } : {}), ...(path ? { path } : {}), ...(start ? { start: String(start) } : {}) } };
    }
    case "show_code": {
      const repo = typeof raw.repo === "string" ? repoName(a, raw.repo.trim()) : undefined;
      const path = typeof raw.path === "string" ? raw.path.trim().replace(/^\/+/, "") : "";
      const steps = cleanSteps(raw.steps, plain);
      if (!repo || !okPath(path) || !steps) return null;
      // the ranges are checked in screenCalls, once the file is fetched; until then the steps ride as the payload
      return { id, name: call.name, args: { repo, path }, payload: steps };
    }
    case "show_resume": {
      const steps = cleanSteps(raw.steps, plain);
      // the lines are checked in screenCalls, against the resume as it stands; until then the steps ride as the payload
      return steps ? { id, name: call.name, args: {}, payload: steps } : null;
    }
    case "remember_visitor": {
      const f: Record<string, string> = {};
      for (const k of ["name", "email", "company", "role"]) { const v = plain(raw[k], 120); if (v) f[k] = v; }
      const kind = s("kind"); if (["recruiter", "engineer", "student", "founder", "other"].includes(kind)) f.kind = kind;
      const job = typeof raw.job === "string" ? raw.job.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 2000) : ""; // a posting link is fine here: it is stored, never shown as a link
      if (job) f.job = job;
      return Object.keys(f).length ? { id, name: call.name, args: f } : null;
    }
    case "open_resume":
    case "open_recruiter_mode":
    case "exit_recruiter_mode":
    case "forget_me":
    case "show_xray":
      return { id, name: call.name, args: {} };
    case "arrange_window": {
      const w = s("window"), act = s("action"), spot = s("spot"), size = s("size");
      if (!(WINDOWS as readonly string[]).includes(w) || !(WINDOW_ACTIONS as readonly string[]).includes(act)) return null;
      return { id, name: call.name, args: { window: w, action: act, ...((SPOTS as readonly string[]).includes(spot) ? { spot } : {}), ...((SIZES as readonly string[]).includes(size) ? { size } : {}) } };
    }
    case "start_game": {
      const g = a.games.find((x) => x.id === s("id") || x.name.toLowerCase() === s("id"));
      return g ? { id, name: call.name, args: { id: g.id } } : null;
    }
    case "switch_design": {
      const l = a.looks.find((x) => x.id === s("id") || x.name.toLowerCase() === s("id"));
      return l ? { id, name: call.name, args: { id: l.id } } : null;
    }
    case "draft_email": {
      const subject = plain(raw.subject, 200);
      const body = plain(raw.body, 2000);
      return subject || body ? { id, name: call.name, args: { subject, body } } : null;
    }
    case "render_artifact": {
      const p = parseArtifact(raw);
      return p.ok ? { id, name: call.name, args: { type: p.spec.type, title: p.spec.title }, artifact: p.spec } : null;
    }
    case "check_availability":
    case "suggest_times": {
      // Values are range-checked by runCalendarTool; here only the known keys survive, as strings for the tool row.
      const args = Object.fromEntries(Object.entries(raw).filter(([k, v]) => CALENDAR_KEYS.has(k) && (typeof v === "string" || typeof v === "number")).map(([k, v]) => [k, String(v)]));
      return { id, name: call.name, args };
    }
    case "request_meeting": {
      const m = checkMeeting(raw);
      if (!m.ok) return null;
      const v = m.value;
      // times travel as one newline-joined string (each was collapsed to a single line); undefined fields are dropped
      const args = Object.fromEntries(Object.entries({ name: v.name, email: v.email, company: v.company, role: v.role, times: v.times.join("\n"), notes: v.notes }).filter(([, x]) => x));
      return { id, name: call.name, args: args as Record<string, string> };
    }
    case "operate": {
      const args = validateOperate(raw, a);
      return args ? { id, name: call.name, args } : null;
    }
    case "start_tour": {
      const kind = s("kind"), focus = s("focus");
      if (!isTourKind(kind) || (focus && !a.projects.some((p) => p.slug === focus))) return null;
      return { id, name: call.name, args: { kind, ...(focus ? { focus } : {}) } };
    }
    case "show_each": {
      const what = SHOW_KINDS.find((k) => k === s("what"));
      if (!what) return null;
      const known = what === "looks" ? a.looks : what === "projects" ? a.projects.map((p) => ({ id: p.slug, name: p.title })) : a.roles.map((r) => ({ id: r, name: r }));
      const items = (parseItems(raw.items) ?? []).flatMap((it): ShowItem[] => {
        const k = known.find((x) => x.id === it.id || x.name.toLowerCase() === it.id), say = plain(it.say, 240);
        return k ? [{ id: k.id, ...(say ? { say } : {}) }] : [];
      });
      if (Array.isArray(raw.items) && raw.items.length && !items.length) return null; // named things that aren't here
      return { id, name: call.name, args: { what, ...(items.length ? { items: items.map((i) => i.id).join(", ") } : {}) }, payload: items };
    }
    case "tour_control": {
      const action = s("action");
      return (TOUR_CONTROLS as readonly string[]).includes(action) ? { id, name: call.name, args: { action } } : null;
    }
    case "set_copilot": {
      const state = s("state");
      return state === "on" || state === "off" ? { id, name: call.name, args: { state } } : null;
    }
    case "draw_diagram": {
      // the payload is the rebuilt spec; args stay flat for the tool row
      const p = parseDiagram(raw, a.subjects ?? []);
      return p.ok ? { id, name: call.name, args: { subject: p.spec.subject, title: p.spec.title }, payload: p.spec } : null;
    }
    case "local_time": {
      const v = s("place");
      const p = a.places.find((x) => x.city.toLowerCase() === v || x.key === v) ?? a.places.find((x) => v && v.startsWith(x.city.toLowerCase()));
      return p ? { id, name: call.name, args: { place: p.city }, result: `${localTime(p.tz, now)} in ${p.city}` } : null;
    }
  }
  return null;
}

/** Server-side effects a tool may need: saving what the visitor told the agent (absent for the owner and evals). Every
 *  member is optional, so this is the extension point for tools that must fetch or look something up before they can be
 *  validated (validateToolCall stays sync and pure): add an optional member here, pass it from the routes that offer
 *  the tool, and use it in that tool's screenCalls branch, like readCode for read_code. */
export type ToolCtx = {
  /** Screen actions run at once (voice mode, or Wingsuit on) rather than becoming buttons; the replies say so. */
  immediate?: boolean;
  /** False when recruiter mode hasn't come up yet in a typed chat: switching pages needs the visitor's yes first. */
  recruiterAsked?: boolean;
  /** The voice session's tool route (/api/voice/tool): the only caller allowed the LIVE_ONLY tools. */
  live?: boolean;
  remember?: (facts: Record<string, string>) => Promise<boolean>;
  /** forget_me: erases this browser's memory and self-given details (absent for the owner and evals). */
  forget?: () => Promise<boolean>;
  readCode?: (repo?: string, path?: string, start?: number) => Promise<{ text: string; summary: string }>;
  /** draw_diagram: a subject's display name and grounding vocabulary (lib/agent/diagram-vocab); null when unknown. */
  vocab?: (subject: string) => Promise<{ name: string; words: ReadonlySet<string> } | null>;
  /** show_xray: this conversation's meter (clamped by the route) and the model names (null when X-ray doesn't name them). */
  meter?: Meter;
  models?: XrayNames | null;
  /** show_code: one file's text and its GitHub page (built from allow-listed names), or why it can't be read. */
  readFile?: (repo: string, path: string) => Promise<{ ok: true; body: string; href: string } | { ok: false; error: string }>;
  /** Typed chat: the files read so far this turn ("repo/path"). show_code on one that isn't here would point at guessed lines. */
  seen?: Set<string>;
  /** show_resume: the current resume's text (redacted at sync), "" when there is none. */
  resumeText?: () => Promise<string>;
};

/** Validates a step's calls in order, caps side effects, and runs calendar lookups (`visitorTz` is the server-checked
 *  zone and overrides whatever the model passed). Returns the kept calls and, for every call (kept or not), the
 *  tool message the model sees next step. */
export async function screenCalls(calls: ToolCall[], a: Allowed, now = new Date(), visitorTz?: string, ctx: ToolCtx = {}): Promise<{ kept: ValidCall[]; replies: { id: string; content: string }[] }> {
  const kept: ValidCall[] = [];
  const replies: { id: string; content: string }[] = [];
  let effects = 0;
  let lookups = 0;
  let artifacts = 0;
  let draws = 0;
  const seen = ctx.seen && new Set(ctx.seen); // as the step began: a file read in this same step wasn't seen by the model yet
  for (const c of calls) {
    const v = validateToolCall(c, a, now);
    if (!v && c.name === "show_resume") { replies.push({ id: c.id, content: RESUME_STEPS_HELP }); continue; }
    if (!v) {
      const why = c.name === "request_meeting" ? meetingError(c.arguments) : "";
      const bad = c.name === "render_artifact" ? artifactError(c.arguments) : "";
      const op = c.name === "operate" ? controlError(c.arguments, a) : "";
      const sketch = c.name === "draw_diagram" ? diagramError(c.arguments, a) : "";
      // a misheard repo name ("Lunatic" for Luhnatic) is worth one more try, not a give-up
      if (c.name === "read_code" || c.name === "show_code") { replies.push({ id: c.id, content: "Rejected: no public repo of his by that exact name, or a path that can't be read. Call read_code with no repo to list his repos, then try again with the exact name (and a path from its file list)." }); continue; }
      replies.push({ id: c.id, content: why ? `Rejected: ${why} Ask the visitor to fix it, then call request_meeting again.` : bad ? `Rejected: ${bad} Fix the data and call render_artifact once more, or answer in text.` : op ? `Rejected: ${op} Fix it and call operate again, or answer in text.` : sketch ? `Rejected: ${sketch} Fix it and call draw_diagram once more, or explain in words.` : "Rejected: unknown tool or argument. Do not retry it; answer in text." });
      continue;
    }
    if (LIVE_ONLY.has(v.name) && !ctx.live) { replies.push({ id: c.id, content: "Rejected: that only works in voice mode. Answer in text." }); continue; }
    // reading a toy's state answers the model, and only voice mode sends the page's answer back to it
    if (v.name === "operate" && v.args.action === "state" && !ctx.live) { replies.push({ id: c.id, content: "Rejected: a toy's state can only be read in voice mode. Answer from what the visitor told you." }); continue; }
    if (v.name === "draw_diagram") {
      // the scope lock's last server layer: every label must come from what is published about the subject
      if (++draws > 1) { replies.push({ id: c.id, content: "Rejected: one sketch at a time." }); continue; }
      const spec = v.payload as Diagram;
      const vocab = ctx.vocab ? await ctx.vocab(spec.subject) : null;
      if (!vocab) { replies.push({ id: c.id, content: "Rejected: the whiteboard is unavailable right now. Explain in words." }); continue; }
      const g = groundDiagram(spec, vocab.words);
      if (!g.ok) {
        console.info(`[diagram] rejected subject=${spec.subject} unknown=[${g.unknown.join(",")}] specific=${g.specific}/${g.boxes}`);
        replies.push({ id: c.id, content: groundingRefusal(vocab.name, g.bad) });
        continue;
      }
      kept.push({ ...v, result: `${spec.nodes.length} boxes` });
      replies.push({ id: c.id, content: "Drawing it on the whiteboard now. The page speaks each box's line as it appears: say one short intro sentence only, and don't describe the boxes yourself." });
      continue;
    }
    if (v.name === "show_xray") {
      // nothing model-written: the boxes are RAG_PIPELINE, the numbers the clamped meter, the names the server's
      if (++draws > 1) { replies.push({ id: c.id, content: "Rejected: one sketch at a time." }); continue; }
      const meter = clampMeter(ctx.meter), names = cleanNames(ctx.models);
      kept.push({ ...v, result: "pipeline", payload: { meter, names } });
      replies.push({ id: c.id, content: xrayReply(meter, names) });
      continue;
    }
    if (v.artifact) {
      if (++artifacts > MAX_ARTIFACTS) { replies.push({ id: c.id, content: "Rejected: one artifact per answer." }); continue; }
      kept.push(v);
      replies.push({ id: c.id, content: "Rendered for the visitor. Do not repeat its data in text; add at most one sentence of takeaway." });
      continue;
    }
    if (CALENDAR.has(v.name)) {
      if (++lookups > MAX_CALENDAR) { replies.push({ id: c.id, content: "Rejected: too many calendar lookups this step." }); continue; }
      const out = await runCalendarTool(v.name, { ...JSON.parse(c.arguments || "{}"), ...(visitorTz ? { visitorTz } : {}) }, now.getTime());
      kept.push({ ...v, result: out.summary });
      replies.push({ id: c.id, content: JSON.stringify(out.result) });
      continue;
    }
    if (v.name === "read_code") {
      if (++lookups > MAX_CALENDAR) { replies.push({ id: c.id, content: "Rejected: too many lookups this step." }); continue; }
      const out = ctx.readCode ? await ctx.readCode(v.args.repo, v.args.path, Number(v.args.start) || undefined) : { text: "Code reading is unavailable here.", summary: "unavailable" };
      ctx.seen?.add(`${v.args.repo}/${v.args.path}`);
      kept.push({ ...v, result: out.summary });
      replies.push({ id: c.id, content: out.text });
      continue;
    }
    if (v.name === "show_code") {
      const { repo, path } = v.args, steps = v.payload as CodeStep[]; // validateToolCall rebuilt them just above
      if (seen && ctx.readCode && !seen.has(`${repo}/${path}`)) {
        ctx.seen?.add(`${repo}/${path}`);
        replies.push({ id: c.id, content: `Rejected: you hadn't read ${path}, so those line numbers are guesses. Here it is; call show_code again with lines from it.\n${(await ctx.readCode(repo, path)).text}` });
        continue;
      }
      const file = ctx.readFile ? await ctx.readFile(repo, path) : { ok: false as const, error: "Code reading is unavailable here." };
      if (!file.ok) { replies.push({ id: c.id, content: `Rejected: ${file.error} Explain it in words instead.` }); continue; }
      const view = viewWindow(file.body, Math.min(...steps.map((s) => s.from)));
      if (!checkSteps(steps, view)) { replies.push({ id: c.id, content: `Rejected: lines must be between ${view.start} and ${viewEnd(view)} of ${path}; read it with read_code first.` }); continue; }
      const walk: CodeWalk = { repo, path, lang: langOf(path), ...view, steps, href: file.href };
      kept.push({ ...v, result: `${steps.length} step${steps.length === 1 ? "" : "s"}`, payload: walk });
      replies.push({ id: c.id, content: ctx.immediate ? "Shown. The page narrates each step; say one short intro sentence only, and if they just asked to see his code, that the rest is on his GitHub." : WALK_BUTTON });
      continue;
    }
    if (v.name === "show_resume") {
      // the steps are checked against the same numbered lines the backend's instructions carry (resumeLines)
      const r = screenResumeWalk(v.payload as ResumeStep[], ctx.resumeText ? await ctx.resumeText() : "");
      if (r.ok) kept.push({ ...v, result: `${r.walk.steps.length} step${r.walk.steps.length === 1 ? "" : "s"}`, payload: r.walk });
      replies.push({ id: c.id, content: r.ok ? (ctx.immediate ? RESUME_SHOWN : WALK_BUTTON) : r.reply });
      continue;
    }
    if (v.name === "remember_visitor") {
      const ok = ctx.remember ? await ctx.remember(v.args) : false;
      kept.push({ ...v, result: ok ? "Noted for Rithvik" : "Not saved" });
      replies.push({ id: c.id, content: ok ? "Saved. Thank them briefly (Rithvik will see it); don't repeat it back in full." : "Could not save; carry on without mentioning it." });
      continue;
    }
    if (v.name === "forget_me") {
      const ok = ctx.forget ? await ctx.forget() : false;
      kept.push({ ...v, result: ok ? "Forgot this visitor" : "Nothing remembered" });
      replies.push({ id: c.id, content: ok
        ? "Forgotten. Tell them conversation logs are kept as the privacy page says, and they can email Rithvik to delete everything."
        : "Nothing is remembered about this visitor between visits. Tell them so; conversation logs are kept as the privacy page says, and they can email Rithvik to delete everything." });
      continue;
    }
    if (v.name === "open_recruiter_mode" && ctx.recruiterAsked === false) { replies.push({ id: c.id, content: "Rejected: ask first, in words, whether they'd like recruiter mode; call it only after they say yes." }); continue; }
    const toggle = isWindowToggle(v);
    if ((SIDE_EFFECTS.has(v.name) || toggle) && ++effects > MAX_SIDE_EFFECTS) { replies.push({ id: c.id, content: "Rejected: too many actions this step. To show several things one by one, call show_each once." }); continue; }
    kept.push(v);
    // say what really happened: everything runs at once, except what always waits for a click, or with Wingsuit off
    const acted = (v.name === "arrange_window" && !toggle) || (ctx.immediate && !needsButton(v));
    if (v.name === "open_recruiter_mode" && acted) { replies.push({ id: c.id, content: "Switching to recruiter mode now. Say one short line like \"Switching you over now\"; the conversation carries on there." }); continue; }
    if (v.name === "exit_recruiter_mode" && acted) { replies.push({ id: c.id, content: "Going back to the full site now. Say one short line like \"Taking you back now\"; the conversation carries on there." }); continue; }
    if ((v.name === "start_tour" || v.name === "show_each") && acted) { replies.push({ id: c.id, content: v.name === "start_tour" ? TOUR_STARTED : SHOW_STARTED }); continue; }
    if (v.name === "tour_control") { replies.push({ id: c.id, content: "Sent to the visitor's screen; say so in a few words." }); continue; }
    const button = v.name === "open_recruiter_mode"
      ? "Offered as an \"Open recruiter mode\" button in the chat; it has not opened. Tell the visitor they can tap it."
      : v.name === "exit_recruiter_mode" ? "Offered as a \"Back to the full site\" button in the chat; the page hasn't changed. Tell the visitor they can tap it."
      : "Offered as a button the visitor may click. Do not claim it already happened.";
    replies.push({ id: c.id, content: v.result ?? (acted ? "Sent to the visitor's page, which carries it out as you answer. Say you're doing it (\"Opening it now\"), not that it is done; never mention a button." : button) });
  }
  return { kept, replies };
}

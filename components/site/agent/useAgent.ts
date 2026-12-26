"use client";
import { speak, stopSpeaking } from "./speech";
import { performAsync } from "./cursor";
import { past, planned, setKit, stopFlying, type Outcome } from "../wingsuit/run";
import { carried, carryOut, forgetLast, prepare, read, tellVoice, walkBusy } from "./requests";
import { changesPage, saidMore, showsMore, type Ask } from "@/lib/wingsuit/request";
import { walkWord } from "@/lib/wingsuit/reflex";
import { sayOutcome } from "@/lib/wingsuit/say";
import { keepSeen } from "../wingsuit/windows";
import { windowEl } from "../windows/stack";
import { outcomeReply, refusal, settled, windowOpen, type Check } from "./outcome";
import { RESUME_KEY, SAME_REQUEST_MS, comment, direct as tellLive, liveActive, liveId, liveQuiet, onLive } from "./live";
import { stopEra } from "./stop";
import { play } from "./sfx";
import { LOOK_WAIT, lookTurn, operate } from "../play/bus";
import { needsClick, operateLabel } from "@/lib/agent/operate";
import { adminHeaders } from "@/lib/admin-tab";
import { useCallback, useEffect, useRef, useState } from "react";
import { historyMessages, loadHistory, pushHistory, saveHistory, stepHistory } from "@/lib/agent/history";
import { IGNORE_SELECTOR } from "@/lib/agent/ask";
import { isTyping } from "./keys";
import { panelCoversPage } from "./highlight";
import { lookPoint, reveal, spotOf } from "./visible";
import { resolveTarget } from "@/lib/agent/targets";
import { parseArtifact } from "@/lib/agent/artifacts";
import { parseDiagram } from "@/lib/agent/diagram";
import { clampMeter, cleanNames, xraySpecs } from "@/lib/agent/xray";
import { meterNow } from "@/lib/agent/session-meter";
import { sketchOnBoard } from "./whiteboard";
import { parseWalk, type CodeWalk } from "@/lib/agent/code";
import { startCodeWalk } from "./codeWalk";
import { parseResumeWalk, RESUME_SHOWN } from "@/lib/agent/resume-walk";
import { startResumeWalk } from "./resumeWalk";
import { collectContext } from "@/lib/agent/context";
import { citedNumbers } from "@/lib/agent/highlight";
import { loadResume, prove, resumeReady } from "./proof";
import { capOffers, MAX_OFFERS } from "@/lib/agent/offers";
import { isDeclineAnswer, normalizeActions, type ChatAction } from "@/lib/chat-actions";
import { normalizeSuggestions, parseFrames, type AgentEvent, type Source } from "@/lib/suggestion-protocol";
import { GAMES, PLAY } from "@/lib/play/games";
import { createShareLink } from "@/app/agent/share-actions";
import type { Content } from "@/lib/content/types";
import type { ComposerMeta } from "../SiteProvider";
import { formatAge, usageLines, type Usage } from "@/lib/agent/status";
import { buildTranscriptMarkdown, transcriptFilename } from "@/lib/transcript";
import { feedDelta, flushTurns, liveTurns, type TurnOp, type Who } from "@/lib/voice-turns";
import { runSlash } from "./slash";
import { answerStarter } from "./starters";
import type { LookOutcome } from "../DesignProvider";
import type { Design, Item, NewItem, Turn } from "./types";
import { wingOn } from "../wingsuit/flight";
import { showEach, startTour, type TourHost } from "./tour";
import { markActing, walkControl, walkPlaying, walkRunning } from "./walk";
import { makeRoom, putAside } from "./room";
import { setCopilot } from "./copilot";
import { isTourKind, type TourKind } from "@/lib/agent/tour";
import { SHOW_KINDS, parseItems } from "@/lib/agent/show-each";
import { tourChip } from "@/lib/agent/starters";

/** What the agent needs from the surrounding site. */
export type Host = {
  content: Content;
  design: Design;
  openCase: (slug: string) => void;
  openResume: (o?: { window?: boolean }) => void;
  openComposer: (subject?: string, body?: string, meta?: ComposerMeta) => void;
  openPlay: (id?: string) => void;
  /** Opens the code window on a walk (absent where the site has none, e.g. a lab harness). */
  openCode?: (walk: CodeWalk) => void;
  lite: boolean;
  setLite: (on: boolean) => void;
  close: () => void;
  toggleFull: () => void;
  toast: (message: string) => void;
  /** Slug of the case sheet the visitor came from, for page context. */
  caseSlug?: string | null;
  /** Opens/closes/moves/resizes a floating window (validated args); returns what happened, for the tool row. */
  arrange?: (a: Record<string, string>) => string;
};

type Cooldown = { until: number; status: 429 | 503 };
/** A validated tool call as runTool takes it: the stream's tool frame, plus voice mode's structured payload. */
type ToolEvent = Extract<AgentEvent, { t: "tool" }> & { payload?: unknown };
type Run = { ctl: AbortController; answered: boolean };
/** A proposed action waiting to become a button: nothing runs until the visitor clicks it. A `go` that resolves to
 *  false failed (the meeting send), and its button becomes clickable again. */
type Offer = { key: string; label: string; go: () => void | Promise<boolean>; detail?: string[]; once?: boolean };

/** A page selection older than this is no longer what the next question is about (ms). */
const SELECTION_TTL = 2 * 60_000;
/** The longest a voice action may take before the model is told it may not have happened (a toy's own limit is 10 s). */
const ACTION_MS = 15_000;
/** Why a look switch did not happen, worded for the visitor; the outcomes left out are fine. */
const LOOK_WHY: Partial<Record<LookOutcome, string>> = {
  unknown: "that look isn't on this page", failed: "the look didn't load", replaced: "another look was picked meanwhile",
};
const shortOutcome = (o: Outcome) => clip(sayOutcome(o.text), 160);
/** What the opening and closing buttons of arrange_window call each window. */
const WINDOW_NAMES: Record<string, string> = { chat: "the chat", email: "the email window", resume: "the resume", play: "Play", project: "the project", code: "the code window" };
/** The window each opening action brings up, by its offer key. */
const OPENS: Record<string, string> = { case: "project", resume: "resume", game: "play", compose: "email" };
/** What a window shows: "" when closed, a project's title, a toy's id, else just "open". */
const winState = (win: string): string => !windowOpen(win) ? "" : (win === "project" ? windowEl(win)?.getAttribute("aria-label") : win === "play" ? document.querySelector('[id^="play-tab-"][aria-selected="true"]')?.id.slice(9) : "") || "open";
/** Told to the voice when it would show something over a walk that is showing things itself. */
const WALK_BUSY = "Rejected: the page is showing things one by one right now and says the lines itself. Add nothing; tour_control pauses or stops it.";
/** The reply for an action a stop kept from running. */
const DROPPED = "Rejected: the visitor said stop, so this did not run.";
/** "Undo" for a tour or things shown one by one: ends it if it is still going. */
const endWalk = () => { if (!walkRunning()) return false; walkControl("stop"); return true; };
/** arrange_window "open" keys match the other tools' keys for the same window, so one button covers both. */
const OPEN_KEYS: Record<string, string> = { email: "compose", resume: "resume", play: "play" };

const SESSION_KEY = "rithvik-agent-session";
/** The server-issued conversation id for this tab, or null (no storage, or no turn answered yet). */
const readSession = () => { try { return sessionStorage.getItem(SESSION_KEY); } catch { return null; } };
const writeSession = (id: string | null) => { try { if (id) sessionStorage.setItem(SESSION_KEY, id); else sessionStorage.removeItem(SESSION_KEY); } catch { /* private mode: the id just isn't remembered */ } };

/** Clips a question for the Search(...) row. */
const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** open_project → OpenProject, for the tool row. */
const pascal = (s: string) => s.replace(/(^|_)(\w)/g, (_, __, c: string) => c.toUpperCase());
/** The [n] markers an answer cites, in first-seen order, limited to real sources. */
const cited = (text: string, sources: Source[]) =>
  citedNumbers(text).map((n) => sources.find((s) => s.n === n)).filter((s): s is Source => !!s);

/** The agent's state machine: transcript items, real turns, the /api/chat stream, action buttons. */
const LOG_KEY = "rithvik-agent-log";
/** A full load on purpose: recruiter mode is its own root layout (the conversation is carried in sessionStorage). */
// eslint-disable-next-line @next/next/no-location-assign-relative-destination -- crosses root layouts
const leaveFor = (path: "/recruiter" | "/") => location.assign(path);
/** Crosses into or out of recruiter mode; mid-conversation by voice it lets RAG finish the sentence and the next page
 *  resumes voice mode. */
function crossTo(path: "/recruiter" | "/") {
  if (!liveActive()) { leaveFor(path); return; }
  try { sessionStorage.setItem(RESUME_KEY, "1"); } catch { /* voice won't resume */ }
  void liveQuiet().then(() => {
    // the visitor ended voice mode while RAG finished its sentence: the next page must not start it again
    if (!liveActive()) try { sessionStorage.removeItem(RESUME_KEY); } catch { /* nothing stored */ }
    leaveFor(path);
  });
}

/** The tab's saved conversation, minus action rows (their buttons can't survive a reload), with streaming stopped and
 *  Undo keys dropped (their callbacks are gone with the old page). */
function restoreLog(): { items: Item[]; turns: Turn[] } | null {
  try {
    const j = JSON.parse(sessionStorage.getItem(LOG_KEY) || "null") as { items?: Item[]; turns?: Turn[] } | null;
    if (!j?.items?.length) return null;
    const items = j.items.filter((i) => i.kind !== "actions").map((i): Item =>
      i.kind === "answer" ? { ...i, streaming: false } : i.kind === "tool" && i.undo ? { ...i, undo: false } : i);
    return { items, turns: j.turns ?? [] };
  } catch { return null; }
}
/** Saves the conversation for this tab (last 80 rows; storage can be full or blocked, which only loses the carry-over). */
function saveLog(items: Item[], turns: Turn[]) {
  try { sessionStorage.setItem(LOG_KEY, JSON.stringify({ items: items.slice(-80), turns: turns.slice(-20) })); } catch { /* not carried over */ }
}

export function useAgent(host: Host) {
  // The conversation survives page loads in this tab (recruiter mode is a full load): restored from sessionStorage.
  const [saved] = useState(restoreLog);
  const [items, setItems] = useState<Item[]>(() => saved?.items ?? [{ id: 0, kind: "banner" }]);
  const [turns, setTurns] = useState<Turn[]>(() => saved?.turns ?? []);
  const [busySince, setBusySince] = useState<number | null>(null);
  const [cooldown, setCooldown] = useState<Cooldown | null>(null);
  const [usage, setUsage] = useState<Usage>({ tokens: 0 }); // rate-limit headers, trailer tokens and timings
  const [sessionId, setSessionId] = useState<string | null>(readSession); // lazy: the dock only mounts client-side
  // Lazy init (not an effect): the dock only mounts client-side, so localStorage is there.
  const [history, setHistory] = useState<string[]>(() => loadHistory(typeof localStorage === "undefined" ? undefined : localStorage));

  const seq = useRef(saved ? Math.max(0, ...saved.items.map((i) => i.id)) : 0);
  // Keep the saved copy current (a beat after changes settle, so a streaming answer isn't written per token).
  useEffect(() => {
    const t = setTimeout(() => saveLog(items, turns), 400);
    return () => clearTimeout(t);
  }, [items, turns]);
  const run = useRef<Run | null>(null);
  const hIdx = useRef(-1);
  const direct = useRef(false); // the typed message being answered is a command: its actions run at once, Wingsuit on or off
  const leaving = useRef<"/recruiter" | "/" | null>(null); // the page to cross to once the answer being written is out
  const flying = useRef<object | null>(null); // the typed request Wingsuit is carrying out
  const asks = useRef(0); // counts what was typed (and every Esc): an action still waiting its turn for an older one is dropped
  const line = useRef<{ n: number; last: Promise<unknown> }>({ n: 0, last: Promise.resolve() }); // page actions running or waiting their turn
  const offers = useRef<Offer[]>([]); // this turn's proposals, turned into one row of buttons when the turn ends
  const presses = useRef(new Map<number, Offer["go"]>()); // button id → its action (held here so rows stay plain data)
  const shown = useRef<{ row: number | null; keys: string[] }>({ row: null, keys: [] }); // this turn's button row, so the late fallback offers join it
  const meeting = useRef<{ row: number; id: number } | null>(null); // the live "Send meeting request" button; a newer request replaces it
  const undos = useRef(new Map<number, () => void>());
  const selection = useRef({ text: "", at: 0 }); // last text the visitor selected on the page (not in the dock or a field)

  // Remember the page selection so "explain this" still has it after focus moves to the prompt. A press anywhere
  // outside the dock starts over (a deselected quote must not tag along), and so does time.
  useEffect(() => {
    const onSel = () => {
      const s = document.getSelection();
      const node = s?.anchorNode instanceof Element ? s.anchorNode : s?.anchorNode?.parentElement;
      const text = s?.toString().trim() ?? "";
      // Chrome and Safari report a focused field's selection here too: the composer or a login field is not page text
      const active = document.activeElement;
      if (!text || node?.closest(IGNORE_SELECTOR) || (active && (isTyping(active) || active.closest(IGNORE_SELECTOR)))) return;
      selection.current = { text: text.slice(0, 500), at: Date.now() };
    };
    const onPress = (e: PointerEvent) => { if (!(e.target instanceof Element && e.target.closest(".agent"))) selection.current = { text: "", at: 0 }; };
    document.addEventListener("selectionchange", onSel);
    document.addEventListener("pointerdown", onPress, true);
    return () => { document.removeEventListener("selectionchange", onSel); document.removeEventListener("pointerdown", onPress, true); };
  }, []);

  const patch = useCallback((id: number, f: (i: Item) => Item) => setItems((p) => p.map((i) => (i.id === id ? f(i) : i))), []);
  /** Takes back a row's action (its Undo button, or "undo that"). False when that was done already. */
  const undo = useCallback((id: number): boolean => {
    const f = undos.current.get(id);
    if (!f) return false;
    undos.current.delete(id);
    f();
    patch(id, (i) => (i.kind === "tool" ? { ...i, undo: false, result: `${i.result ?? ""} · undone` } : i));
    return true;
  }, [patch]);

  /** Appends a row. `takeBack` (tool rows only) is held in a ref so state stays plain data and the
   *  callback never runs inside a state updater. */
  const add = useCallback((it: NewItem, takeBack?: () => void): number => {
    const id = ++seq.current;
    if (takeBack) { undos.current.set(id, takeBack); past.add(() => undo(id)); }
    setItems((p) => [...p, { ...it, ...(takeBack ? { undo: true } : {}), at: Date.now(), id } as Item]);
    return id;
  }, [undo]);

  /** Records a proposed action; it becomes a button at the end of the turn and never runs by itself. */
  const offer = useCallback((key: string, label: string, go: Offer["go"], extra?: Pick<Offer, "detail" | "once">) => {
    offers.current.push({ key, label, go, ...extra });
  }, []);

  /** Removes the live meeting button unless it was already sent (a row left with no buttons goes too). */
  const retireMeeting = useCallback(() => {
    const old = meeting.current;
    meeting.current = null;
    if (!old) return;
    presses.current.delete(old.id);
    setItems((p) => p.flatMap((i): Item[] => {
      if (i.id !== old.row || i.kind !== "actions") return [i];
      const b = i.buttons.find((x) => x.id === old.id);
      if (!b || b.clicked) return [i];
      const rest = i.buttons.filter((x) => x !== b);
      return rest.length ? [{ ...i, buttons: rest, detail: undefined }] : [];
    }));
  }, []);

  /** Shows the pending proposals as buttons under the answer: a new row, or appended to this turn's row when the
   *  fallback actions arrive after the tool ones. Deduped by target and capped across the whole turn. */
  const flushOffers = useCallback(() => {
    const t = shown.current;
    const fresh = capOffers(offers.current.filter((o) => !t.keys.includes(o.key)), MAX_OFFERS - t.keys.length);
    offers.current = [];
    if (!fresh.length) return;
    const buttons = fresh.map((o) => {
      const id = ++seq.current;
      presses.current.set(id, o.go);
      return { id, key: o.key, label: o.label, clicked: false, ...(o.once ? { once: true } : {}) };
    });
    t.keys.push(...fresh.map((o) => o.key));
    const detail = fresh.find((o) => o.detail)?.detail;
    // a newer meeting request (the visitor corrected the time) retires the old, unsent button and the details it listed
    const m = buttons.find((b) => b.key === "meeting");
    if (m && meeting.current?.row !== t.row) retireMeeting(); // same row: deduped by key already
    if (t.row === null) t.row = add({ kind: "actions", buttons, detail });
    else patch(t.row, (i) => (i.kind === "actions" ? { ...i, buttons: [...i.buttons, ...buttons], detail: i.detail ?? detail } : i));
    if (m) meeting.current = { row: t.row, id: m.id };
  }, [add, patch, retireMeeting]);

  /** Runs a button's action. Buttons stay live (until /clear) so a visitor can come back to an older answer; a send
   *  that failed (its action resolves to false) is clickable again so it can be retried. */
  const press = useCallback((rowId: number, buttonId: number) => {
    const go = presses.current.get(buttonId);
    if (!go) return;
    past.next(); // a click of the visitor's own is a request like any other to "undo"
    const mark = (clicked: boolean) => patch(rowId, (i) => (i.kind === "actions" ? { ...i, buttons: i.buttons.map((b) => (b.id === buttonId ? { ...b, clicked } : b)) } : i));
    mark(true);
    const r = go();
    if (r instanceof Promise) void r.then((ok) => { if (!ok) mark(false); });
  }, [patch]);

  /** Scrolls the page to the first id that exists, its top at the top of what the visitor can see (beside or above the
   *  chat, never behind it). On a phone the open panel covers the page, so it closes first. */
  const scroll = useCallback((ids: string[]) => {
    const el = ids.map((id) => document.getElementById(id)).find(Boolean);
    if (!el) return;
    if (panelCoversPage()) host.close();
    void makeRoom(el, true).then(() => reveal(el, "start"));
  }, [host]);

  /** A scroll target's display name for its button. */
  const sectionName = useCallback((target: string) => {
    if (target.startsWith("project-")) return host.content.projects.find((p) => `project-${p.slug}` === target)?.title ?? "Work";
    if (target.startsWith("experience-")) return host.content.experience.find((r) => `experience-${r.slug}` === target)?.org ?? "Experience";
    return target === "top" ? "the top" : target[0].toUpperCase() + target.slice(1);
  }, [host]);

  /** Opens the composer from the agent, tagged with this conversation so the email's owner-only context links to it. */
  const compose = useCallback((subject?: string, body?: string) => host.openComposer(subject, body, { agentSessionId: readSession() ?? undefined }), [host]);

  /** Offers an external link as a button (its URL comes from the database, never from the model). */
  const offerLink = useCallback((a: ChatAction) => offer(`link:${a.url}`, `${a.label} ↗`, () => { window.open(a.url, "_blank", "noopener,noreferrer"); }), [offer]);

  /** Sends a meeting request the visitor just clicked Send on; the row shows the outcome. Only ever called from that
   *  button. Resolves to whether it went, so a failed send leaves the button clickable for a retry. */
  const sendMeeting = useCallback(async (m: Record<string, string>): Promise<boolean> => {
    const rid = add({ kind: "tool", name: "Meeting", args: m.email });
    const done = (result: string) => patch(rid, (i) => (i.kind === "tool" ? { ...i, result } : i));
    try {
      const res = await fetch("/api/agent/meeting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...m, times: (m.times ?? "").split("\n"), sessionId: readSession() }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      done(res.ok ? `Sent. Rithvik will reply to ${m.email}` : `${j.error || "Could not send right now."} The button above still works.`);
      return res.ok;
    } catch {
      done("Could not send right now. The button above still works.");
      return false;
    }
  }, [add, patch]);

  // A walk outlives the render that started it, so it reads the newest host when it acts.
  const hostRef = useRef(host);
  useEffect(() => { hostRef.current = host; });
  /** What tours and one-by-one walks use of the page. */
  const walkHost = useCallback((): TourHost => ({
    content: hostRef.current.content, openCase: (s) => hostRef.current.openCase(s), openResume: () => hostRef.current.openResume(),
    closeLayer: (k) => { hostRef.current.arrange?.({ window: k === "case" ? "project" : k, action: "close" }); },
    hidePanel: () => hostRef.current.close(),
    openPlay: (id) => hostRef.current.openPlay(id), setLite: (on) => hostRef.current.setLite(on),
    looks: () => {
      const d = hostRef.current.design;
      if (!d) return null; // a lab harness without the switcher
      return { current: d.current, set: (id) => d.setDesign(id, undefined, { silent: true }), // the tour's line names it; no toast
        offered: d.entries.flatMap((x) => (x.kind === "design" ? [{ id: x.id, name: x.meta.name }] : [])) };
    },
  }), []);
  /** Typed chat keeps each line of a walk in the log. */
  const caption = useCallback((text: string) => { add({ kind: "answer", text, streaming: false }); }, [add]);
  /** Starts a tour on the page. `ok` false: it didn't start, `reply` says why. */
  const beginTour = useCallback((kind: TourKind, focus?: string) => { const r = startTour(kind, walkHost(), { focus, caption }); if (r.ok) past.add(endWalk); return r; }, [walkHost, caption]);
  /** A tour the visitor asked for directly (/tour, the starter chip): it starts at once, logged as a row. */
  const tourNow = useCallback((kind: TourKind) => {
    const r = beginTour(kind);
    add({ kind: "tool", name: "Tour", args: kind, result: r.ok ? `Narrating the ${kind} tour` : r.reply });
  }, [add, beginTour]);

  /** Handles a model tool call the server already validated; the client re-checks names against content.
   *  Voice mode (`now`), Wingsuit on, or a typed command: the visitor's go-ahead, so it happens at once with a tool row.
   *  With Wingsuit off, what the model proposes in typed chat becomes a button instead. A meeting request, clearing the
   *  artboard and exports always wait for a click. `e.payload` is the server-built structure of a tool that has
   *  one (ValidCall.payload; rebuild it with the feature's parser). A case may return the result text for the voice
   *  model (or a promise of it), e.g. a toy's own state line; liveTool then sends that instead of the server's reply. */
  const runTool = useCallback((e: ToolEvent, now = false): void | string | Promise<string> => {
    const a = e.args ?? {};
    const tool = { name: pascal(e.name), args: Object.values(a).map((v) => clip(String(v), 40)).join(", ") };
    const acts = now || direct.current || wingOn();
    if (e.id !== "wing" && walkBusy(e.name, a)) {
      if (!now) add({ kind: "tool", name: tool.name, args: tool.args, result: "Didn't happen: a walk is showing things" });
      return WALK_BUSY;
    }
    /** Remembers what window `win` shows now; the result notes how to put that back once it has changed. */
    const track = (win: string) => {
      const was = winState(win);
      return () => {
        if (winState(win) === was) return;
        const h = hostRef.current, p = win === "project" && h.content.projects.find((x) => was === `Project: ${x.title}`);
        if (!was) past.add(() => { h.arrange?.({ window: win, action: "close" }); });
        else if (p) past.add(() => h.openCase(p.slug));
        else if (win === "play") past.add(() => h.openPlay(was));
        else if (win === "project" || win === "code") past.stuck(); // what they showed can't be asked for by name
        else past.add(() => { h.arrange?.({ window: win, action: "open" }); });
      };
    };
    /** Resolves to whether it ran: a stop drops what was still waiting its turn. Nothing when it became a button. */
    const act = (key: string, label: string, go: Offer["go"], extra?: Pick<Offer, "detail" | "once">): void | Promise<boolean> => {
      if (!acts || extra?.once) return offer(key, label, go, extra);
      let ran = false;
      const mine = () => { ran = true; markActing(); return go(); }; // what RAG opens itself never prompts a co-pilot remark
      add({ kind: "tool", name: tool.name, args: tool.args, result: label.replace(/^[↗↓]\s*/, "") });
      return performAsync(e.name, a, mine).then(() => ran);
    };
    /** Adds an action's row once its outcome is known, says so in a toast when typed (the answer text is already out),
     *  and returns the reply for the voice model. `why` is "" when it worked. */
    const report = (did: string, why: string): string => {
      add({ kind: "tool", name: tool.name, args: tool.args, result: why ? `Didn't happen: ${why}` : did });
      if (why && !now) host.toast(`${did}: ${why}`);
      return outcomeReply(did, why);
    };
    /** act() for something the page can check: at once, it resolves only after `check` sees the effect (or gives up), so
     *  neither the row nor RAG claims an action that didn't happen. */
    const actChecked = (key: string, label: string, go: () => void, check: Check): void | Promise<string> => {
      if (!acts) return offer(key, label, () => { go(); past.stuck(); });
      const mine = () => { markActing(); go(); };
      const kind = key.split(":")[0], win = e.name === "arrange_window" ? a.window : OPENS[kind], moved = win ? track(win) : null, y = scrollY;
      return performAsync(e.name, a, mine).then(() => settled(check)).then((why) => {
        if (!why) {
          if (OPENS[kind]) keepSeen(OPENS[kind]);
          if (moved) moved(); else if (Math.abs(scrollY - y) > 4) past.add(() => scrollTo({ top: y }));
        }
        return report(label.replace(/^[↗↓]\s*/, ""), why);
      });
    };
    /** Goes into or out of recruiter mode: by voice once RAG has finished its sentence, typed once the answer is out. */
    const cross = (path: "/recruiter" | "/", key: string, label: string) => {
      if (!acts) return offer(key, label, () => crossTo(path));
      add({ kind: "tool", name: tool.name, args: tool.args, result: label });
      if (run.current && !now) leaving.current = path; else crossTo(path);
    };
    /** Nothing to act on here: the voice hears why (never the server's "done"); typed chat just offers nothing. */
    const cannot = (why: string) => (now ? `Rejected: ${why}` : undefined);
    switch (e.name) {
      case "read_code":
        add({ kind: "tool", name: "ReadCode", args: [a.repo, a.path].filter(Boolean).join(", ") || "repos", result: e.result ?? "read" });
        return;
      case "show_code": {
        // the page trusts no frame: the walk is rebuilt through its own parser before anything is shown
        const walk = parseWalk(e.payload), open = host.openCode;
        // the server already replied "Shown": say otherwise, or RAG would talk about a window nobody sees
        if (!walk || !open) return "Rejected: the code window could not open here. Explain the code in words instead.";
        act(`code:${walk.repo}/${walk.path}`, `Walk through ${walk.path}`, () => {
          if (!windowOpen("code")) past.add(() => { hostRef.current.arrange?.({ window: "code", action: "close" }); });
          return startCodeWalk(walk, open);
        });
        return;
      }
      case "show_resume": {
        const walk = parseResumeWalk(e.payload); // rebuilt and re-checked: the page trusts no frame
        const no = "Rejected: the resume can't be highlighted on this page. Describe those parts of the resume in words instead.";
        if (!walk) return no;
        // the server already replied "Shown": the page answers instead, once it knows a resume window came up (recruiter
        // mode shows the resume inline and has none), or RAG would introduce a walk nobody sees
        return new Promise<string>((done) => {
          const ran = act("resume-walk", "Walk through the resume", () => { const moved = track("resume"); void startResumeWalk(walk, () => host.openResume({ window: true })).then((ok) => { if (ok) { keepSeen("resume"); moved(); } done(ok ? RESUME_SHOWN : no); }); });
          if (ran) void ran.then((r) => { if (!r) done(DROPPED); }); else done("");
        });
      }
      case "remember_visitor": // saved on the server; the row keeps it visible that the agent noted it
        add({ kind: "tool", name: "Noted", args: Object.keys(a).join(", "), result: e.result ?? "Noted for Rithvik" });
        return;
      case "forget_me": // erased on the server; the chip goes with the memory
        add({ kind: "tool", name: "Forget", args: "", result: e.result ?? "Forgot this visitor" });
        setUsage((p) => ({ ...p, memory: false }));
        return;
      case "arrange_window":
        // opening or closing a window is a side effect like the others
        if (a.action === "open" || a.action === "close") {
          const key = a.action === "close" ? `close:${a.window}` : OPEN_KEYS[a.window] ?? `open:${a.window}`;
          if (a.action === "close" && acts && !windowOpen(a.window)) return report(`Close ${WINDOW_NAMES[a.window] ?? a.window}`, "it isn't open");
          let why = "";
          return actChecked(key, `${a.action === "open" ? "Open" : "Close"} ${WINDOW_NAMES[a.window] ?? a.window}`,
            () => { why = refusal(hostRef.current.arrange?.(a) ?? "Rejected: windows can't be arranged on this page."); },
            () => why || windowOpen(a.window) === (a.action === "open"));
        }
        // moving, resizing or raising what is already open is layout only: no navigation or data, so it applies at once.
        // A window opened a moment ago may still be mounting, so it is waited for; one that isn't open can't be moved.
        return settled(() => windowOpen(a.window), 1500).then((shut) => {
          const el = shut ? null : windowEl(a.window), docked = a.window === "chat" && el?.dataset.detached !== "true";
          const { left, top, width, height } = el?.style ?? {};
          const r = shut ? "" : hostRef.current.arrange?.(a) ?? "Rejected: windows can't be arranged on this page.", name = WINDOW_NAMES[a.window] ?? a.window;
          const why = shut ? `${name} isn't open` : refusal(r);
          if (!why && (a.spot || a.size)) past.add(docked ? () => { hostRef.current.arrange?.({ window: "chat", action: "dock" }); } : () => { const w = windowEl(a.window); if (!w) return false; Object.assign(w.style, { left, top, width, height }); });
          return report(why ? `Arrange ${name}` : r, why);
        });
      case "local_time":
        add({ kind: "tool", name: tool.name, args: tool.args, result: e.result ?? "time unavailable" });
        return;
      case "check_availability":
      case "suggest_times":
        // The server already ran it; the summary is free/busy and times only.
        add({ kind: "tool", name: "Calendar", args: [e.name, a.startISO ?? a.fromISO].filter(Boolean).join(", "), result: e.result ?? "Calendar unavailable" });
        return;
      case "switch_design": {
        const d = host.design;
        const entry = d?.entries.find((x) => x.id === a.id);
        // no design engine on this page (recruiter mode) or a look it doesn't list: never let the server's "done" stand
        if (!d || !entry) return cannot("the look can't be changed on this page.");
        const name = entry.kind === "design" ? entry.meta.name : entry.name;
        /** Switches, then logs and answers with how it ended; the row's Undo goes back to the look before. */
        const change = async (): Promise<string> => {
          const prev = hostRef.current.design?.current ?? d.current;
          const out = await d.setDesign(a.id), why = LOOK_WHY[out] ?? "";
          if (why) return report(`Switch to ${name}`, why);
          if (out === "same") return `Nothing to change: ${name} is already the look on screen. Tell the visitor.`;
          add({ kind: "tool", name: tool.name, args: a.id, result: `Applied ${name}` }, () => { void d.setDesign(prev); });
          return outcomeReply(`switched to ${name}`, "");
        };
        if (!acts) { offer(`design:${a.id}`, `Switch to ${name}`, () => { void change(); }); return; }
        return (async () => {
          // acting at once, the agent may not flash the page (one look change per 3 s, three per 10 s): wait the turn
          if (hostRef.current.design?.current !== a.id && !(await lookTurn())) {
            if (!now) host.toast("The look just changed. Ask again in a moment.");
            return LOOK_WAIT;
          }
          let done: Promise<string> | undefined;
          const go = () => { markActing(); done = change(); };
          await performAsync(e.name, a, go);
          return done ?? outcomeReply(`Switch to ${name}`, "the action was dropped");
        })();
      }
      case "open_project": {
        const p = host.content.projects.find((x) => x.slug === a.slug);
        if (!p) return cannot("that project isn't on this page.");
        return actChecked(`case:${p.slug}`, `↗ Open ${p.title}`, () => host.openCase(p.slug),
          () => windowEl("project")?.getAttribute("aria-label") === `Project: ${p.title}`);
      }
      case "show_section": {
        if (!/^[a-z0-9-]+$/.test(a.id ?? "")) return cannot("there is no such section.");
        const r = resolveTarget(a.id), ids = r.kind === "case" ? [a.id, "work"] : r.ids;
        const el = ids.map((id) => document.getElementById(id)).find(Boolean);
        // every target falls back to the top of the page: going there instead is not going to the section
        if (!el || (el.id === "top" && a.id !== "top")) return cannot("this page has no such section.");
        return actChecked(`scroll:${a.id}`, `↓ Go to ${sectionName(a.id)}`, () => scroll(ids), () => spotOf(el) !== null);
      }
      case "request_meeting": {
        if (!a.name || !a.email || !a.times) return cannot("a meeting request needs a name, an email and at least one time. Ask for what is missing.");
        const detail = [`To: Rithvik`, `Name: ${a.name}`, `Email: ${a.email}`, a.company && `Company: ${a.company}`, a.role && `Role: ${a.role}`,
          `Times: ${a.times.split("\n").join(" · ")}`, a.notes && `Notes: ${a.notes}`].filter((x): x is string => !!x);
        act("meeting", "Send meeting request", () => sendMeeting(a), { detail, once: true });
        return;
      }
      case "open_resume": { // recruiter mode shows it inline and scrolls there instead of opening a window
        const inline = () => { const el = location.pathname === "/recruiter" && document.getElementById("resume"); return !!el && spotOf(el) !== null; };
        return actChecked("resume", "Open resume", () => host.openResume(), () => windowOpen("resume") || inline());
      }
      case "open_recruiter_mode": {
        // already there: say so, or the voice would announce a switch that never comes
        if (location.pathname === "/recruiter") return now ? "Rejected: the visitor is already in recruiter mode." : undefined;
        return cross("/recruiter", "recruiter", "Open recruiter mode"); // RAG asked first and the visitor said yes
      }
      case "exit_recruiter_mode": { // the way back out, the same way in
        if (location.pathname !== "/recruiter") return now ? "Rejected: the visitor is already on the full site, not in recruiter mode." : undefined;
        return cross("/", "full-site", "Back to the full site");
      }
      case "operate": { // a toy, the open project or performance mode, through the toy bus (components/site/play/bus.ts)
        const label = operateLabel(a);
        if (!label) return now ? "Rejected: the page can't do that." : undefined; // never let the server's "done" stand
        let back: (() => unknown) | undefined;
        const run = () => { play("click"); return operate(a.target, a.action, a, host, (f) => { back = f; }); };
        const moved = track(a.target === "case" ? "project" : "play"), lite = host.lite;
        /** What "undo" does about it: performance mode flips back, a window shows what it did, a toy goes back to how it
         *  was set (a game's round can't). */
        const note = () => {
          if (a.target === "case") moved();
          else if (a.target !== "site") { if (a.action === "state") return; moved(); if (back) past.add(back); else past.stuck(); }
          else if (lite !== (a.on === "true")) past.add(() => hostRef.current.setLite(lite));
        };
        const why = (r: string) => (r.startsWith("Rejected") ? r.replace(/^Rejected:\s*/, "") : "");
        if (!acts || needsClick(a)) { offer(`op:${label}`, label, () => { void run().then((r) => { if (why(r)) host.toast(why(r)); else note(); }); }); return; }
        // The row is added once the toy answers, so a refusal ("no project window is
        // open") never shows as done; the toy's state line goes back to the voice model and is offered as an aside.
        return new Promise<string>((done) => {
          let ran = false;
          const go = () => {
            ran = true;
            void run().then((r) => {
              add({ kind: "tool", name: tool.name, args: tool.args, result: why(r) || label });
              if (!why(r)) note();
              done(r);
              if (now && !why(r)) comment(r);
              if (!now && why(r)) host.toast(why(r)); // typed: the answer's text is already out
            });
          };
          void performAsync(e.name, a, go).then(() => { if (!ran) done(DROPPED); });
        });
      }
      case "draw_diagram": { // voice only: the server grounded every label; the page lays it out and narrates it
        const p = parseDiagram(e.payload);
        if (!p.ok) return "Rejected: the sketch couldn't be drawn. Explain it in words instead.";
        add({ kind: "tool", name: "Whiteboard", args: p.spec.title, result: `${p.spec.nodes.length} boxes` });
        // the reply already went back (RAG talks while the board loads); a board that never comes is explained in words
        void sketchOnBoard(p.spec, host).then((ok) => { if (!ok) { comment("the whiteboard did not load; explain in words"); host.toast("The whiteboard didn't load"); } });
        return;
      }
      case "show_xray": { // voice only: RAG's own pipeline with this conversation's numbers (all server-built, re-checked here)
        const p = (e.payload ?? {}) as { meter?: unknown; names?: unknown };
        const { diagram, stats } = xraySpecs(clampMeter(p.meter), cleanNames(p.names));
        const card = () => { const s = parseArtifact(stats); if (s.ok) add({ kind: "artifact", spec: s.spec }); };
        // phones and performance mode get the numbers as a card; so does a whiteboard that didn't load
        if (host.lite || window.innerWidth < 640) { card(); return; }
        add({ kind: "tool", name: "XRay", args: "", result: "Drawing the pipeline" });
        void sketchOnBoard(diagram, host).then((ok) => { if (!ok) card(); });
        return;
      }
      case "start_game": {
        const g = GAMES.find((x) => x.id === a.id);
        if (!g) return cannot("there is no such game.");
        return actChecked(`game:${g.id}`, `Play ${g.name}`, () => host.openPlay(g.id), () => document.getElementById(`play-tab-${g.id}`)?.getAttribute("aria-selected") === "true");
      }
      case "draft_email":
        if (acts) { // the clone opens an empty draft and types it in front of the visitor
          const moved = track("email");
          return performAsync(e.name, a, () => {}, { open: () => compose("", ""), subject: a.subject ?? "", body: a.body ?? "" })
            .then(() => settled(() => windowOpen("email"))).then((why) => { if (!why) moved(); return why; }).then((why) => report("Typed the draft into the email window (not sent)", why));
        }
        return actChecked("compose", "Draft email", () => compose(a.subject ?? "", a.body ?? ""), () => windowOpen("email"));
      case "open_toy": { // Wingsuit only: any Play toy, the games included
        const g = PLAY.find((x) => x.id === a.id);
        if (!g) return cannot("there is no such toy.");
        return actChecked(`game:${g.id}`, `Open ${g.name}`, () => host.openPlay(g.id), () => document.getElementById(`play-tab-${g.id}`)?.getAttribute("aria-selected") === "true");
      }
      case "use_site": { // several steps, or a control no other tool covers: Wingsuit plans it from what is on the page
        const goal = a.goal ?? "";
        if (!goal) return cannot("nothing was asked for.");
        if (!acts) { offer(`wing:${goal}`, `Do it: ${clip(goal, 40)}`, () => { void carryOut(read(goal)); }); return; }
        return carryOut(read(goal)).then((o) => {
          add({ kind: "tool", name: "Wingsuit", args: clip(goal, 60), result: o.none ? "Nothing to do on the page" : shortOutcome(o) });
          if (!now && !o.none) add({ kind: "answer", text: sayOutcome(o.text), streaming: false }); // typed: the model answered before this was known
          if (o.failed && now) return `${o.text}\nDo it with your other tools if one fits; otherwise say plainly that it didn't work.`;
          return o.text || "Rejected: that isn't something to do on the page. Answer in words.";
        });
      }
      case "start_tour": { // the voice hears the tour's own reply
        if (!isTourKind(a.kind)) return cannot("there is no such tour.");
        const kind = a.kind, focus = a.focus;
        if (!now) { act("tour", "Start the tour", () => { const r = beginTour(kind, focus); if (!r.ok) add({ kind: "note", text: r.reply }); }); return; }
        const r = beginTour(kind, focus);
        add({ kind: "tool", name: tool.name, args: tool.args, result: r.ok ? `Narrating the ${kind} tour` : r.reply });
        return r.reply;
      }
      case "show_each": { // looks, projects or roles one by one, each with its line (./tour)
        const what = SHOW_KINDS.find((k) => k === a.what), items = parseItems(e.payload) ?? undefined; // the page trusts no frame
        if (!what) return cannot("that can't be shown one by one.");
        const start = () => { const r = showEach(what, items, walkHost(), caption); if (r.ok) past.add(endWalk); add({ kind: "tool", name: tool.name, args: tool.args, result: r.ok ? `Showing ${what} one by one` : r.reply }); return r.reply; };
        if (!acts) { offer(`show:${what}`, `Show the ${what} one by one`, () => { start(); }); return; }
        return start();
      }
      case "tour_control": { // steering a walk already on screen: applies at once
        const r = walkControl(a.action ?? "");
        add({ kind: "tool", name: tool.name, args: tool.args, result: r });
        return r;
      }
      case "set_copilot": { // voice only ("stop commenting"): the switch in the voice picker follows
        const on = a.state === "on";
        setCopilot(on);
        add({ kind: "tool", name: tool.name, args: tool.args, result: on ? "Co-pilot on" : "Co-pilot off" });
        return on ? "Co-pilot remarks are on." : "Co-pilot remarks are off: no more unprompted remarks. Say so in a few words.";
      }
    }
  }, [add, offer, compose, host, scroll, sectionName, sendMeeting, beginTour, walkHost, caption]);

  // An action that waited its turn runs with the page as it is by then, not as it was when it was asked for.
  const toolRef = useRef(runTool);
  useEffect(() => { toolRef.current = runTool; });

  /** Copies text and says how it went (a toast either way). Resolves to whether the clipboard took it. */
  const copy = useCallback(async (text: string, msg: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text); // throws when there is no clipboard API (insecure context) or it is refused
      host.toast(msg);
      return true;
    } catch {
      host.toast("Could not copy: the browser blocked the clipboard");
      return false;
    }
  }, [host]);

  /** Copies a read-only link to this conversation (the server mints it for the session this tab holds). Where the
   *  browser won't take it, the link goes into the chat as a row to copy by hand. `log` (from /share) always adds the row. */
  const share = useCallback(async (log = false) => {
    if (!sessionId) return;
    const row = (result: string) => add({ kind: "tool", name: "Share", args: "link", result });
    // Started while the click is still the current gesture: Safari only allows clipboard writes then, and the link
    // needs a server round trip first, so the clipboard is handed a promise of the text instead of the text.
    const link = createShareLink(sessionId).then((r) => { if (!r.ok) throw new Error(r.error); return location.origin + r.path; });
    let copied = false;
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard.write) throw new Error("no ClipboardItem");
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": link.then((u) => new Blob([u], { type: "text/plain" })) })]);
      copied = true;
    } catch {
      try { await navigator.clipboard.writeText(await link); copied = true; } catch { /* shown in the chat below instead */ }
    }
    let url: string;
    try { url = await link; } catch (e) {
      const why = e instanceof Error && e.message ? e.message : "Could not create a link";
      host.toast(why);
      if (log) row(why);
      return;
    }
    if (copied) { host.toast("Link copied · expires in 30 days"); if (log) row("Link copied · expires in 30 days"); }
    else { host.toast("Copy the link from the chat"); row(`Copy this link (expires in 30 days): ${url}`); }
  }, [add, host, sessionId]);

  // The export reads the latest rows through a ref, so the callbacks below stay stable.
  const itemsRef = useRef(items);
  const usageRef = useRef(usage);
  useEffect(() => { itemsRef.current = items; usageRef.current = usage; });

  /** The whole conversation as Markdown: every row the panel shows, under a session/model header. */
  const exportMd = useCallback(() => buildTranscriptMarkdown(itemsRef.current, Date.now(), {
    session: readSession(), model: process.env.NEXT_PUBLIC_CHAT_MODEL, design: host.design?.current, tokens: usageRef.current.tokens,
  }), [host]);

  const copyChat = useCallback(() => copy(exportMd(), "Chat copied"), [copy, exportMd]);

  /** Saves the Markdown as rag-chat-<date-time>.md through a throwaway link. */
  const downloadChat = useCallback(() => {
    const url = URL.createObjectURL(new Blob([exportMd()], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = transcriptFilename(Date.now());
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000); // after the click has been handled
  }, [exportMd]);

  /** Reads this visitor's windows (typed chat and voice mode, or "admin: no limits") into the status bar, quietly. */
  const refreshUsage = useCallback(async () => {
    try {
      const r = await fetch("/api/chat/usage", { cache: "no-store", headers: adminHeaders() });
      if (!r.ok) return;
      const j = (await r.json()) as { admin?: boolean; limit?: number; remaining?: number; reset?: number | null; voice?: { limit: number; remaining: number; reset: number | null } | null; memory?: boolean };
      setUsage((p) => (j.admin ? { ...p, admin: true }
        : { ...p, limit: j.limit, remaining: j.remaining, reset: j.reset ?? undefined, voice: j.voice ? { limit: j.voice.limit, remaining: j.voice.remaining, reset: j.voice.reset ?? undefined } : p.voice, memory: j.memory === true }));
    } catch { /* the status bar keeps what it had */ }
  }, []);

  /** The /usage row: this visitor's hourly window (a free read, it never counts as a turn), tokens and timings. */
  const showUsage = useCallback(async () => {
    const rid = add({ kind: "tool", name: "Usage", args: "", result: "checking…" });
    let u = usageRef.current;
    try {
      const r = await fetch("/api/chat/usage", { cache: "no-store", headers: adminHeaders() });
      if (r.ok) {
        const j = (await r.json()) as { limit: number; remaining: number; reset: number | null };
        u = { ...u, limit: j.limit, remaining: j.remaining, reset: j.reset ?? undefined };
        setUsage(u);
      }
    } catch { /* fall back to what the last response said */ }
    patch(rid, (i) => (i.kind === "tool" ? { ...i, result: "This visitor, this session", lines: usageLines(u, process.env.NEXT_PUBLIC_CHAT_MODEL, Date.now()) } : i));
  }, [add, patch]);

  /** "Forget me" from /forget or the status-line chip: erases this browser's memory and shared details on the server,
   *  then reports what happened as a row. */
  const forgetMe = useCallback(async () => {
    const rid = add({ kind: "tool", name: "Forget", args: "", result: "forgetting…" });
    let result = "Could not reach the server; try again, or email Rithvik to delete everything";
    try {
      const r = await fetch("/api/agent/forget", { method: "POST", headers: adminHeaders() });
      if (r.ok) {
        const j = (await r.json()) as { forgotten?: boolean };
        result = j.forgotten ? "Forgot this visitor · logs follow /privacy; email Rithvik to delete everything" : "Nothing remembered about this browser";
        setUsage((p) => ({ ...p, memory: false }));
      } else if (r.status === 429) result = "Too many requests; try again later";
    } catch { /* keeps the could-not-reach result */ }
    patch(rid, (i) => (i.kind === "tool" ? { ...i, result } : i));
  }, [add, patch]);

  /** Marks every answer row of the turn as finished. */
  const settle = useCallback((ids: number[]) => ids.forEach((id) => patch(id, (i) => (i.kind === "answer" ? { ...i, streaming: false } : i))), [patch]);
  const answerIds = useRef<number[]>([]);

  /** Stops the in-flight turn. Before the answer completes it leaves "Interrupted"; after, it only drops the trailing chips. */
  const interrupt = useCallback(() => {
    stopSpeaking(); // a new question or Esc silences any reply being read aloud
    asks.current++;
    if (flying.current) { stopFlying(); flying.current = null; setBusySince(null); add({ kind: "note", text: "Interrupted" }); }
    leaving.current = null;
    const r = run.current;
    if (!r) return;
    run.current = null;
    r.ctl.abort();
    setBusySince(null);
    settle(answerIds.current);
    if (!r.answered) add({ kind: "note", text: "Interrupted" });
  }, [add, settle]);

  /** Files a typed exchange: in the history, read aloud when the speaker is on, and told to a running voice session. */
  const settleTurn = useCallback((q: string, a: string, at = Date.now()) => {
    setTurns((p) => [...p, { q, a, suggestions: [], at }]);
    if (!liveActive()) void speak(a); // no-op unless the visitor turned the speaker on
    tellVoice(q, a);
  }, []);

  /** Runs page actions one after another, in the order they were asked for ("open it, then make it big"), typed or by
   *  voice. The first runs at once; one that is no longer `wanted` by its turn doesn't run (null). */
  const inTurn = useCallback(<T,>(job: () => T | Promise<T>, wanted: () => boolean): T | null | Promise<T | null> => {
    const l = line.current, r = l.n ? l.last.then(() => (wanted() ? job() : null)) : job();
    if (r instanceof Promise) {
      l.n++;
      const limit = new Promise((f) => { setTimeout(f, ACTION_MS); }); // one that never answers can't hold the rest
      l.last = Promise.race([r, limit]).catch(() => { /* whoever asked hears of it */ }).finally(() => { l.n--; });
    }
    return r;
  }, []);

  /** One question to /api/chat, rendered progressively from protocol v2 frames. History is real turns only. */
  const converse = useCallback(async (q: string) => {
    const me: Run = { ctl: new AbortController(), answered: false };
    run.current = me;
    answerIds.current = [];
    offers.current = [];
    leaving.current = null;
    forgetLast();
    shown.current = { row: null, keys: [] };
    setBusySince(Date.now());
    const gone = () => run.current !== me; // interrupted or cleared: stop touching the transcript
    const mine = asks.current, era = stopEra(), wanted = () => asks.current === mine && stopEra() === era;
    const at = Date.now();
    const sel = selection.current;
    const quote = sel.text && Date.now() - sel.at < SELECTION_TTL ? sel.text : undefined;
    const context = collectContext({ design: host.design?.current, caseSlug: host.caseSlug ?? undefined, selection: quote }, lookPoint());
    selection.current = { text: "", at: 0 }; // a quote applies to one question
    let sources: Source[] = [];
    let answer = "", acted = false; // acted: RAG did something on the page this turn
    const finish = () => {
      if (me.answered) return;
      me.answered = true;
      setBusySince(null);
      settle(answerIds.current);
      const refs = cited(answer, sources), no = isDeclineAnswer(answer), notes = no ? refs : prove(answer, refs, !acted);
      const row = notes.length ? add({ kind: "sources", items: notes }) : null;
      // an answer from the cache can beat the resume's lines here: they join the row when they come
      if (row !== null && !no && !resumeReady()) void loadResume().then(() => patch(row, (i) => (i.kind === "sources" ? { ...i, items: prove(answer, refs, false) } : i)));
      flushOffers(); // the tools' proposals appear with the answer, not after the slower suggestions
      settleTurn(q, answer, at);
      const totalMs = Date.now() - at, to = leaving.current;
      setUsage((p) => ({ ...p, totalMs }));
      if (to) setTimeout(() => crossTo(to), 1200); // time to read the last line, and for saveLog to carry it over
    };
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        signal: me.ctl.signal,
        body: JSON.stringify({
          message: q,
          // Whole exchanges only (6 messages), so the oldest answer never arrives without its question; completed
          // turns only, no notices or interrupted turns.
          messages: historyMessages(turns),
          offered: turns.slice(-2).flatMap((t) => t.suggestions),
          context,
          sessionId: readSession() ?? undefined,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          acts: direct.current || wingOn(), // off: actions become buttons, and the model should say so
          command: direct.current,
        }),
      });
      if (gone()) return;
      const num = (h: string) => { const v = res.headers.get(h); return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined; };
      const limit = num("X-RateLimit-Limit"), remaining = num("X-RateLimit-Remaining");
      if (limit !== undefined && remaining !== undefined) setUsage((p) => ({ ...p, limit, remaining, reset: num("X-RateLimit-Reset") }));
      if (res.headers.get("X-Agent-Admin")) setUsage((p) => ({ ...p, admin: true }));
      const cache = res.headers.get("x-vercel-cache") ?? res.headers.get("x-cache") ?? undefined; // only when the host sends one
      const sid = res.headers.get("X-Agent-Session");
      if (sid && sid !== readSession()) { writeSession(sid); setSessionId(sid); }
      if (!res.ok) {
        const text = (await res.text().catch(() => "")).trim();
        if (res.status === 429 || res.status === 503) {
          const secs = Number(res.headers.get("Retry-After")) || (res.status === 429 ? 3600 : 60);
          setCooldown({ until: Date.now() + secs * 1000, status: res.status });
        }
        add({ kind: "note", tone: "warn", text: text || "Something went wrong. Try again." });
        return;
      }
      if (!res.body) throw new Error("Something went wrong. Try again.");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = "";
      let first = true; // first body chunk = time to first byte
      let seen = 0; // parts already handled; the last one may be a text run that is still growing
      const rows = new Map<number, number>(); // part index → answer item id (events map to -1)
      while (true) {
        const { done, value } = await reader.read();
        if (gone()) return;
        if (done) break;
        if (first) { first = false; const ttfbMs = Date.now() - at; setUsage((p) => ({ ...p, ttfbMs, cache, cached: false })); }
        acc += decoder.decode(value, { stream: true });
        const parts = parseFrames(acc);
        answer = parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
        for (let i = Math.max(0, seen - 1); i < parts.length; i++) {
          const p = parts[i];
          if (p.type === "text") {
            const id = rows.get(i);
            if (id !== undefined) patch(id, (it) => (it.kind === "answer" ? { ...it, text: p.text.trim() } : it));
            else if (p.text.trim()) {
              const nid = add({ kind: "answer", text: p.text.trim(), streaming: true });
              rows.set(i, nid);
              answerIds.current.push(nid);
            }
            continue;
          }
          if (rows.has(i)) continue;
          rows.set(i, -1);
          settle(answerIds.current); // text before an event is complete
          const e = p.event;
          if (e.t === "rewrite") add({ kind: "tool", name: "Rewrite", args: `"${clip(e.q, 60)}"` });
          else if (e.t === "search") {
            const top = (e.top ?? []).map((h) => `${h.src} ${Number(h.score).toFixed(2)}`).join(", ");
            add({ kind: "tool", name: "Search", args: `site, "${clip(e.q)}"`, result: `${e.n} record${e.n === 1 ? "" : "s"}${top ? ` · ${top}` : " · answering from the profile"}` });
          } else if (e.t === "cache") {
            setUsage((p) => ({ ...p, cached: true }));
            add({ kind: "tool", name: "Cache", args: "semantic", result: `hit · answered ${formatAge(e.age)} ago` });
          } else if (e.t === "sources") sources = Array.isArray(e.items) ? e.items : [];
          else if (e.t === "tool") {
            if (changesPage(e.name)) acted = true;
            const r = changesPage(e.name) ? inTurn(() => toolRef.current(e), wanted) : runTool(e);
            if (r instanceof Promise) void r.then(() => { if (wanted()) flushOffers(); }, () => { /* its row says so */ }); // a button proposed after the answer was out
          }
          else if (e.t === "artifact") {
            const a = parseArtifact(e.spec); // the client trusts no frame: rebuild it through the same gate
            if (a.ok) add({ kind: "artifact", spec: a.spec });
          }
          else if (e.t === "done") finish();
          else if (e.t === "trailer") {
            const used = Number(e.usage?.total_tokens);
            if (used > 0) setUsage((p) => ({ ...p, tokens: p.tokens + used, lastTokens: used }));
            normalizeActions(e.actions).forEach(offerLink);
            flushOffers(); // the links join the row (or start it), ahead of the follow-up chips
            const chips = normalizeSuggestions(e.suggestions);
            if (chips.length) {
              setTurns((t) => t.map((x) => (x.at === at ? { ...x, suggestions: chips } : x)));
              add({ kind: "suggest", chips });
            }
          }
        }
        seen = parts.length;
      }
      if (!answer && !me.answered) {
        add({ kind: "note", tone: "warn", text: "No answer came back. Try again." });
        return;
      }
      finish();
    } catch (e) {
      if (gone()) return;
      settle(answerIds.current);
      add({ kind: "note", tone: "warn", text: e instanceof Error && e.message ? e.message : "Something went wrong. Try again." });
    } finally {
      if (!gone()) {
        run.current = null;
        setBusySince(null);
      }
    }
  }, [add, host, inTurn, patch, offerLink, flushOffers, runTool, settle, settleTurn, turns]);

  /** A typed request for the page. When it turns out not to be one, or the planner is down, the chat takes it as usual,
   *  with its own tools. */
  const command = useCallback(async (ask: Ask) => {
    const at = Date.now(), me = flying.current = {};
    setBusySince(at);
    const o = await carryOut(ask);
    if (flying.current !== me) return; // interrupted, or replaced by a newer request, meanwhile
    flying.current = null;
    setBusySince(null);
    if (o.none || o.failed) { void converse(ask.text); return; }
    const a = sayOutcome(o.text);
    add({ kind: "answer", text: a, streaming: false });
    settleTurn(ask.text, a, at);
  }, [add, converse, settleTurn]);

  const clear = useCallback(() => {
    const r = run.current;
    run.current = null;
    r?.ctl.abort();
    offers.current = [];
    shown.current = { row: null, keys: [] }; // the old button row is gone: later buttons start a new one
    meeting.current = null;
    presses.current.clear();
    undos.current.clear();
    past.clear(); forgetLast();
    if (flying.current) { stopFlying(); flying.current = null; }
    asks.current++;
    setBusySince(null);
    setTurns([]);
    setUsage({ tokens: 0 });
    writeSession(null); // a cleared transcript is a new conversation server-side too
    setSessionId(null);
    setItems([{ id: ++seq.current, kind: "banner" }]);
  }, []);

  /** Sends or runs what was typed. False means it was refused and the text should stay in the input. */
  const submit = useCallback((raw: string): boolean => {
    const q = raw.trim();
    if (!q) return false;
    const isSlash = q.startsWith("/"), chip = tourChip(q), steer = walkRunning() ? walkWord(q) : null;
    const ask = isSlash || steer || chip ? null : read(q);
    // the limit is on questions: things to do on the page have their own
    if (ask && !ask.page && cooldown && cooldown.until > Date.now()) {
      add({ kind: "note", tone: "warn", text: "Rate limited. Slash commands and things to do on the page still work; questions resume when the timer clears." });
      return false;
    }
    interrupt();
    past.next();
    if (!steer && walkPlaying()) walkControl("pause"); // typing over a walk holds it, as talking over it does
    const next = pushHistory(history, q);
    setHistory(next);
    saveHistory(typeof localStorage === "undefined" ? undefined : localStorage, next);
    hIdx.current = -1;
    direct.current = false;
    add({ kind: "user", text: q });
    if (isSlash) {
      runSlash(q, {
        add, clear, scroll, copy, turns, exportMd, usage: showUsage, history: next,
        content: host.content, design: host.design, toggleFull: host.toggleFull, close: host.close,
        openCase: host.openCase, openResume: host.openResume, openComposer: compose,
        openPlay: host.openPlay, lite: host.lite, setLite: host.setLite, share: () => void share(true), canShare: !!sessionId && turns.length > 0, download: downloadChat,
        canExport: items.some((i) => i.kind === "user"), // the same test as the header's Copy/Download buttons
        forget: () => void forgetMe(), tour: tourNow,
      });
    }
    else if (steer) add({ kind: "tool", name: "Walk", args: steer, result: walkControl(steer).replace(" The site says the lines; add nothing.", "") });
    else if (chip) tourNow(chip); // a tour chip: the visitor's own click starts it
    // Starter chips answer instantly from content, with no /api/chat call.
    else if (ask) {
      if (ask.page) { direct.current = true; void command(ask); }
      else if (!answerStarter(q, host.content, add, (a) => settleTurn(q, a))) void converse(q);
    }
    return true;
  }, [add, clear, command, compose, converse, cooldown, copy, exportMd, downloadChat, forgetMe, history, host, interrupt, items, scroll, sessionId, settleTurn, share, showUsage, turns, tourNow]);

  /** ↑/↓ through prompt history; returns the text to put in the input, or null when there is none. */
  const recall = useCallback((dir: 1 | -1): string | null => {
    if (!history.length || (dir === -1 && hIdx.current < 0)) return null;
    const r = stepHistory(history, hIdx.current, dir);
    hIdx.current = r.idx;
    return r.value;
  }, [history]);
  /** Ends a history walk (the recalled line was edited or cleared): the next ↑ starts from the newest prompt again. */
  const resetRecall = useCallback(() => { hIdx.current = -1; }, []);

  // What Wingsuit borrows from the agent: its checked actions, the names on this site, the chat log.
  useEffect(() => {
    setKit({
      tool: async (name, args) => (await runTool({ t: "tool", id: "wing", name, args }, true)) ?? "Rejected: that didn't run.",
      known: () => ({
        projects: host.content.projects.map((p) => ({ id: p.slug, name: p.title })),
        looks: host.design?.entries.map((e) => ({ id: e.id, name: e.kind === "design" ? e.meta.name : e.name })) ?? [],
        toys: PLAY.map((p) => ({ id: p.id, name: p.name })), windows: [],
      }),
      aside: putAside,
      row: (name, args, result) => { add({ kind: "tool", name, args, result }); },
    });
  }, [add, host, runTool]);
  useEffect(() => () => { stopFlying("the page changed"); past.clear(); setKit(null); }, []);

  // ---- voice mode (GPT-Live): its transcripts land in the log as ordinary question and answer rows ----
  // Full duplex: the two speakers' deltas interleave, so lib/voice-turns keeps one open row per speaker.
  const live = useRef(liveTurns());
  const liveIds = useRef<Partial<Record<Who, number>>>({}); // each speaker's open row in `items`
  const liveTools = useRef<{ name: string; result: string }[]>([]); // actions taken this voice turn, for the log
  /** Records one finished voice turn: in the history (which seeds a resumed session) and in the server log. */
  const liveCommit = useCallback((q: string, a: string) => {
    const tools = liveTools.current;
    liveTools.current = [];
    if (a) setTurns((p) => [...p, { q, a, suggestions: [], at: Date.now() }]); // a question with no answer isn't a turn yet
    // into the server log too, so the dashboard and share links include voice turns
    void fetch("/api/voice/log", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify({ sessionId: readSession(), user: q, agent: a, tools }) })
      .then((r) => r.json()).then((j: { sessionId?: string }) => { if (j.sessionId && j.sessionId !== readSession()) { writeSession(j.sessionId); setSessionId(j.sessionId); } })
      .catch(() => { /* the log is best-effort */ });
  }, []);
  /** Applies the grouping's changes to the transcript: rows open, grow and close; answers stop streaming; turns log. */
  const liveApply = useCallback((ops: TurnOp[]) => {
    const ids = liveIds.current;
    for (const op of ops) {
      if (op.t === "open") ids[op.who] = add(op.who === "user" ? { kind: "user", text: op.text } : { kind: "answer", text: op.text, streaming: true });
      else if (op.t === "text") {
        const id = ids[op.who], t = op.text;
        if (id !== undefined) patch(id, (i) => (i.kind === "user" || i.kind === "answer" ? { ...i, text: t } : i));
      } else if (op.t === "close") {
        const id = ids[op.who];
        delete ids[op.who];
        if (id !== undefined) patch(id, (i) => (i.kind === "answer" ? { ...i, streaming: false } : i));
      } else liveCommit(op.q, op.a);
    }
  }, [add, patch, liveCommit]);
  /** Ends voice mode's open rows and logs what is left (voice mode stopped). Safe to call more than once. */
  const liveTurnEnd = useCallback(() => liveApply(flushTurns(live.current)), [liveApply]);
  /** Voice mode ended by itself: a lasting row says why and how to pick it back up. */
  const liveEnded = useCallback((message: string) => add({ kind: "note", tone: "warn", text: message }), [add]);
  /** Appends one live transcript delta to its speaker's row. */
  const liveText = useCallback((who: Who, delta: string) => liveApply(feedDelta(live.current, who, delta, Date.now())), [liveApply]);

  /** Voice mode: one tool call from the live model. The server validates it (the same gate as typed chat); then it
   *  runs here at once and the result text goes back to the model. */
  const heard = useRef({ text: "", at: 0 }); // the visitor's current request, as transcribed so far
  const rescued = useRef<{ at: number; result: Promise<Outcome>; since: string } | null>(null); // `since`: their words after it began
  /** The voice agreed to something and never handed it over: it is carried out from the visitor's own words. */
  const liveRescue = useCallback((words: string): Promise<string> | null => {
    const ask = read(words);
    if (!ask.quick && !planned(ask.goal)) return null;
    const me = { at: Infinity, result: carryOut(ask), since: "" }; // Infinity: still running, so still current
    rescued.current = me;
    return me.result.then((o) => {
      me.at = Date.now();
      add({ kind: "tool", name: "Wingsuit", args: clip(ask.text, 60), result: shortOutcome(o) });
      liveTools.current.push({ name: "rescued", result: o.text });
      return o.text;
    });
  }, [add]);
  const showsNow = useRef<Record<string, number>>({}); // things shown since the visitor last spoke, by tool
  const runLive = useCallback(async (name: string, args: string, a: Record<string, unknown>, stopped: () => boolean): Promise<string> => {
    if (walkBusy(name, a)) return WALK_BUSY;
    // a third of the same kind in one request is a walk done by hand, ahead of the voice
    if (showsMore(name, a) && (showsNow.current[name] = (showsNow.current[name] ?? 0) + 1) > 2) return "Rejected: that would run ahead of your voice. Call show_each once instead: the page shows them one by one and says a line over each.";
    // the page is doing this itself (liveRescue): a late hand-over of the same request must not do it twice. Once the
    // visitor has said something more it is another request, and one that didn't work is worth another try.
    const r = rescued.current;
    if (r && changesPage(name) && Date.now() - r.at < 12_000 && !saidMore(r.since)) {
      const { text } = await r.result;
      if (/^Done/m.test(text)) return `Already done on the page a moment ago: ${text}`;
    }
    if (name === "use_site") { // planned from the live page by /api/wingsuit, which has its own checks and limits
      // the backend spells "undo that" out ("undo opening the resume…"): the visitor's own words say it is the plain undo
      const undoing = /^\s*undo\b/i.test(String(a.goal)) && read(heard.current.text).quick?.do === "undo";
      const goal = undoing ? "undo" : String(a.goal ?? "").slice(0, 500);
      const still = "Still working on it on the page. Say so in a few words; don't claim it is done.";
      const late = new Promise<string>((r) => { setTimeout(() => r(still), ACTION_MS); });
      const work = Promise.resolve(toolRef.current({ t: "tool", id: "live", name, args: { goal } }, true));
      const reply = await Promise.race([work, late]) ?? "Rejected: that didn't run.";
      // the voice said it was still working: it hears how it ended, unless the visitor has stopped or replaced it
      if (reply === still) void work.then((r) => { if (r && !stopped() && !/^Stopped:/m.test(r)) tellLive(`The page has finished what it was still working on ("${clip(goal, 120)}"). Result: ${r.slice(0, 500)} Say how it went in a few words; don't delegate it again.`); }, () => { /* the chat log has it */ });
      liveTools.current.push({ name, result: reply });
      return reply;
    }
    let j: { call?: { id: string; name: string; args: Record<string, string>; result?: string; artifact?: unknown; payload?: unknown } | null; reply?: string } = {};
    try {
      const res = await fetch("/api/voice/tool", {
        method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() },
        // lid: this conversation's budgets; X-ray's meter rides along only for show_xray (the server clamps it)
        body: JSON.stringify({ name, arguments: args, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, lid: liveId(), ...(name === "show_xray" ? { meter: meterNow() } : {}) }),
      });
      j = await res.json();
    } catch { return "Rejected: the action could not run."; }
    if (stopped()) return DROPPED; // said while the server was checking the call
    const c = j.call;
    let own: void | string | Promise<string> = undefined; // the page's own result, when the tool has one (a toy's new state)
    if (c) {
      // each voice action gets its own button row: the last typed turn's row (and its cap) belongs to that turn
      offers.current = [];
      shown.current = { row: null, keys: [] };
      if (c.artifact) { const p = parseArtifact(c.artifact); if (p.ok) add({ kind: "artifact", spec: p.spec }); }
      else own = toolRef.current({ t: "tool", id: c.id, name: c.name, args: c.args, result: c.result, ...(c.payload !== undefined ? { payload: c.payload } : {}) }, true);
      flushOffers();
    }
    // nothing may leave the voice waiting: past the limit it hears that the action can't be confirmed
    const late = new Promise<string>((r) => { setTimeout(() => r("Rejected: the page took too long, so it can't be confirmed. Tell the visitor it may not have worked."), ACTION_MS); });
    const reply = typeof own === "string" || own instanceof Promise ? await Promise.race([Promise.resolve(own).catch(() => "Rejected: the action failed."), late]) : j.reply ?? "Rejected.";
    liveTools.current.push({ name, result: reply });
    if (c && changesPage(name) && !reply.startsWith("Rejected") && saidMore(heard.current.text)) carried(heard.current.text); // "no, the other one" is about this
    return reply;
  }, [add, flushOffers]);
  const liveTool = useCallback(async (name: string, args: string): Promise<string> => {
    let a: Record<string, unknown> = {};
    try { a = (JSON.parse(args) as Record<string, unknown> | null) ?? {}; } catch { /* the server answers for bad arguments */ }
    const era = stopEra(), stopped = () => stopEra() !== era;
    const quick = name === "use_site" ? read(String(a.goal ?? "")).quick?.do : null;
    // the backend may ask for several at once: they run in its order. Stopping and undoing never wait
    if (!changesPage(name) || quick === "stop" || quick === "undo") return runLive(name, args, a, stopped);
    return (await inTurn(() => runLive(name, args, a, stopped), () => !stopped())) ?? DROPPED;
  }, [inTurn, runLive]);

  // RAG said it would act and nothing ran (./live tells it so): kept in the voice log, so the dashboard shows how often
  useEffect(() => {
    // while the visitor speaks a command, its plan is fetched already: by the time GPT-Live hands it over it is ready
    let t: ReturnType<typeof setTimeout> | undefined, fresh = false;
    const off = onLive((e) => {
      if (e.t !== "in") return;
      showsNow.current = {};
      if (rescued.current) rescued.current.since += e.text;
      const h = heard.current, now = performance.now();
      if (now - h.at > SAME_REQUEST_MS) fresh = true;
      heard.current = { text: (now - h.at > SAME_REQUEST_MS ? e.text : h.text + e.text).slice(-300), at: now };
      if (fresh && saidMore(heard.current.text)) { fresh = false; past.next(); } // "okay" while RAG works isn't a new request
      clearTimeout(t);
      t = setTimeout(() => prepare(heard.current.text.trim()), 350);
    });
    return () => { clearTimeout(t); off(); };
  }, []);
  useEffect(() => onLive((e) => { if (e.t === "broken") liveTools.current.push({ name: "no_action", result: `Said "${e.said.slice(0, 160)}" but nothing ran` }); }), []);

  /** What the visitor is looking at (design, open case sheet, section in view), without a selection: voice mode's start
   *  context and its page feed. */
  const pageContext = useCallback(() => collectContext({ design: host.design?.current, caseSlug: host.caseSlug ?? undefined }, lookPoint()), [host]);

  return { refreshUsage, forgetMe, liveText, liveTurnEnd, liveEnded, liveTool, liveRescue, pageContext, items, turns, usage, canExport: items.some((i) => i.kind === "user"), copyChat, downloadChat, canShare: !!sessionId && turns.length > 0, share, history, busySince, cooldown, submit, interrupt, press, recall, resetRecall, undo, clear, copy };
}

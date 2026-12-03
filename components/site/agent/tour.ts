import { useSyncExternalStore } from "react";
import type { Content } from "@/lib/content/types";
import { TOUR_CONTROLS, TOUR_STARTED, buildTour, type TourAction, type TourKind, type TourStep } from "@/lib/agent/tour";
import { demoLook } from "@/lib/agent/tour-features";
import { tourDemos, type DemoHost, type TourDemos } from "./tourDemos";
import { seqIndex, type SeqState } from "@/lib/agent/sequencer";
import { narrate, type NarrateControl, type Narration } from "./narrate";
import { calm, hideCursor, performAsync } from "./cursor";
import { liveActive, onLive, think } from "./live";
import { escElsewhere } from "./keys";
import { panelCoversPage } from "./highlight";
import { panelInTheWay, reveal } from "./visible";
import { speechRate } from "./speech";
import { tick } from "./sfx";

/** Showrunner tours on the page: lib/agent/tour builds the stops from Content, the narration driver (./narrate) steps
 *  through them, and this module acts each stop out (the RAG cursor glides and clicks even with cursor mode off) and
 *  keeps a module store, like ./cursor, for the HUD (useTour). Voice speaks each line; typed chat captions it.
 *  The visitor stays in charge: talking, a press or wheel outside the HUD, or Esc pauses it (Esc again stops it), and
 *  it stops when voice mode does. One tour at a time. `acting` marks RAG's own page actions so the co-pilot ignores
 *  them. */

/** What a tour needs from the page (the full tour's demos also run toys and switch looks: DemoHost). */
export type TourHost = DemoHost & {
  content: Content;
  openCase: (slug: string) => void;
  openResume: () => void;
  /** Closes the case sheet, the resume window or the Play window. */
  closeLayer: (kind: "case" | "resume" | "play") => void;
  /** Gets the agent panel out of the way where it covers the page (phones). */
  hidePanel: () => void;
  /** Floats the open chat to the side, so the stops show beside it rather than behind it (desktop). */
  asidePanel?: () => void;
};

/** The HUD's view of the running tour. `voice`: the line is spoken (no caption needed). */
export type TourSnap = { kind: TourKind; i: number; n: number; label: string; line: string; paused: boolean; voice: boolean };

/** RAG acting on the page (a tour stop, a voice or cursor action) until `until` (epoch ms): the co-pilot treats
 *  whatever opens meanwhile as RAG's own doing. */
export const acting = { until: 0 };
/** Marks RAG as acting for the next `ms`. */
export function markActing(ms = 1500) {
  acting.until = Math.max(acting.until, Date.now() + ms);
}

const subs = new Set<() => void>();
let snap: TourSnap | null = null;
type Run = { nar: Narration; steps: TourStep[]; host: TourHost };
let cur: Run | null = null;

/** Visitor words this soon after a voice tour starts are the tail of the request that started it, not an interruption. */
const START_GRACE_MS = 2000;
/** A stop's action gets this long before the co-pilot may react to what it opened. */
const ACT_MS = 4000;
/** The chat floating aside re-renders and moves over a few frames before the first stop measures the page (ms). */
const ASIDE_MS = 250;

const notify = () => subs.forEach((f) => f());

/** True while a tour runs (paused included). */
export const tourRunning = () => cur !== null;

/** The running tour for the HUD, or null. */
export function useTour(): TourSnap | null {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => null);
}

/** Scrolls a section to the top of the part of the page the visitor can see (./visible): at once when calm
 *  (performance mode, reduced motion), else smoothly. */
function scrollTo(id: string) {
  if (id === "top") { window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); return; }
  const el = document.getElementById(id);
  if (el) void reveal(el, "start");
}

/** Acts out one stop: the cursor glides to what it opens or scrolls to and clicks it, then it happens. `alive` turns
 *  false once the visitor stopped the tour or skipped past this stop, so a glide still under way opens nothing. */
async function act(host: TourHost, s: TourStep, alive: () => boolean, demos: TourDemos) {
  tick();
  markActing(ACT_MS);
  const t = s.target ?? "";
  if (s.action === "feature" || s.action === "demo" || s.action === "undo") await demos.act(s, alive);
  else if (s.action === "section") await performAsync("show_section", { id: t || "top" }, () => scrollTo(t || "top"), undefined, alive);
  else if (s.action === "case") await performAsync("open_project", { slug: t }, () => host.openCase(t), undefined, alive);
  else if (s.action === "resume") await performAsync("open_resume", {}, host.openResume, undefined, alive);
  else host.closeLayer(s.action === "close-case" ? "case" : "resume");
  markActing(); // what it opened may still be mounting
}

/** True while the window a stop opened is on screen (the visitor may have closed it while the tour was paused). */
const layerOpen = (action: TourAction) => !!document.querySelector(`[data-win="${action === "case" ? "project" : "resume"}"]`);

/** Steers the running tour; a no-op when none runs. */
const send = (c: NarrateControl) => cur?.nar.send(c);

/** Pauses on the visitor's own moves: a press or wheel outside the HUD (wheeling the chat log to read captions is
 *  fine), or Esc, which stops a tour that is already paused. An Esc that belongs elsewhere (a window the stop opened
 *  has focus, the Artboard, a field) still does its own job there, closing that window, and pauses the tour too.
 *  Returns the cleanup. */
function listen(): () => void {
  const hud = (t: EventTarget | null, also = "") => t instanceof Element && !!t.closest(`.tour-hud${also}`);
  const onPress = (e: PointerEvent) => { if (!hud(e.target)) send("pause"); };
  const onWheel = (e: WheelEvent) => { if (!hud(e.target, ", .agent")) send("pause"); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (escElsewhere(e, document.querySelector(".tour-hud"))) { send("pause"); return; } // left to its owner, not consumed
    e.preventDefault(); // the dock and voice mode leave a handled Esc alone
    send(snap?.paused ? "stop" : "pause");
  };
  document.addEventListener("pointerdown", onPress, true);
  addEventListener("wheel", onWheel, { capture: true, passive: true });
  addEventListener("keydown", onKey, true);
  return () => {
    document.removeEventListener("pointerdown", onPress, true);
    removeEventListener("wheel", onWheel, { capture: true });
    removeEventListener("keydown", onKey, true);
  };
}

/** Starts a `kind` tour (an engineer tour centred on `focus`, a project slug). Typed chat gets each line through
 *  `caption`. `reply` is what the voice model hears: TOUR_STARTED, or why it didn't start. */
export function startTour(kind: TourKind, host: TourHost, o: { focus?: string; caption?: (line: string) => void } = {}): { ok: boolean; reply: string } {
  if (cur) return { ok: false, reply: "A tour is already running. Use tour_control to pause, skip or stop it." };
  const voice = liveActive(), lk = host.looks?.();
  const look = lk ? demoLook(lk.current, lk.offered) : null; // chosen now, so the line can name it
  // copies: a demo that can't run swaps its own step's line for the alt (./tourDemos)
  const steps = buildTour(host.content, kind, o.focus, { look: look?.name, voice }).map((s) => ({ ...s }));
  if (!steps.length) return { ok: false, reply: "There's nothing to tour right now." };
  const demos = tourDemos(host, look), n = steps.length, at = Date.now();
  // on a phone the open chat would hide every stop; on a laptop the docked panel would hide most of each one, so it
  // floats to the side, and the first stop waits a moment for it to get there
  let ready = Promise.resolve();
  if (panelCoversPage()) host.hidePanel();
  else if (host.asidePanel && panelInTheWay()) { host.asidePanel(); ready = new Promise<void>((r) => setTimeout(r, ASIDE_MS)); }
  const offKeys = listen();
  // talking over the cursor's glide pauses too (narrate itself catches talking over a line)
  const offLive = voice ? onLive((e) => { if (e.t === "in" && e.text.trim() && Date.now() - at > START_GRACE_MS) send("pause"); }) : () => {};
  const off = () => { offKeys(); offLive(); };

  // `run` exists before narrate() does: its first state change arrives synchronously, and a quick stop must find it
  const run: Run = { nar: null as unknown as Narration, steps, host };
  /** Mirrors the sequencer into the HUD; tells the voice session about a pause; cleans up when done. */
  const onState = (s: SeqState) => {
    const i = seqIndex(s);
    if (s.k === "done" || i === null) {
      off();
      demos.undoAll(); // the visitor gets their own look back, and no window they didn't open
      if (cur === run) cur = null;
      snap = null;
      hideCursor();
      markActing(0); // the co-pilot's grace runs from the tour's end
      if (voice) think("tour", "The tour has ended.");
    } else {
      const st = steps[i];
      snap = { kind, i, n, label: st.label, line: st.line, paused: s.k === "paused", voice };
      if (s.k === "paused" && voice) think("tour", `Tour paused at stop ${i + 1}/${n} (${st.label}). If the visitor wants to go on, call tour_control resume.`);
    }
    notify();
  };
  cur = run;
  run.nar = narrate({ steps, voice, rate: speechRate(), act: (s, i) => ready.then(() => act(host, s, () => cur === run && seqIndex(run.nar.state()) === i, demos)), caption: voice ? undefined : o.caption, onState });
  return { ok: true, reply: TOUR_STARTED };
}

/** Pauses, resumes, skips or stops the running tour (tour_control, the HUD). Returns what happened, for the voice
 *  model and the tool row. */
export function tourControl(action: string): string {
  const c = cur;
  if (!c) return "No tour is running.";
  if (!(TOUR_CONTROLS as readonly string[]).includes(action)) return "Unknown tour control.";
  const was = c.nar.state();
  const at = seqIndex(was), step = at === null ? undefined : c.steps[at];
  // resuming a stop whose window the visitor closed meanwhile: reopen it, since the line talks about what it shows
  if (action === "resume" && was.k === "paused" && was.acted && step && (step.action === "case" || step.action === "resume") && !layerOpen(step.action)) {
    markActing(ACT_MS);
    if (step.action === "case") c.host.openCase(step.target ?? ""); else c.host.openResume();
  }
  c.nar.send(action as NarrateControl);
  const i = seqIndex(c.nar.state());
  const where = i === null ? "" : `stop ${i + 1} of ${c.steps.length} (${c.steps[i].label})`;
  switch (action) {
    case "pause": return was.k === "paused" ? `Already paused at ${where}.` : `Paused at ${where}.`;
    case "resume": return was.k === "paused" ? `Resumed at ${where}. The site speaks the stops; add nothing.` : "The tour isn't paused.";
    case "stop": return "Stopped the tour.";
    default: return i === null ? "That was the last stop; the tour is over." : `Moved to ${where}.`;
  }
}

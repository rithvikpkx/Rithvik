import { useSyncExternalStore } from "react";
import { seqIndex, type SeqState } from "@/lib/agent/sequencer";
import { TOUR_CONTROLS } from "@/lib/agent/tour";
import { hideCursor } from "./cursor";
import { escElsewhere } from "./keys";
import { liveActive, onLive, think } from "./live";
import { narrate, type NarrateControl, type NarrateStep, type Narration } from "./narrate";
import { holdRoom, stepAside } from "./room";
import { tick } from "./sfx";
import { speechRate } from "./speech";

/** Everything RAG walks a visitor through runs here: tours, the resume, a file of code, a whiteboard sketch, looks or
 *  projects one by one. A walk is a list of steps, each with a line; one runs at a time and a new one replaces it.
 *  This module paces it (./narrate: the voice speaks each line, typed chat shows it), keeps what the visitor sees of it
 *  (useWalk), and gives them the same controls every time: pause, resume, next, back, stop, from the walk's own buttons
 *  or by asking (tour_control). Talking over it pauses it; "stop" ends it.
 *
 *  A new kind of walk is one startWalk() call: its steps and what showing a step does. */

export type WalkKind = "tour" | "resume" | "code" | "board" | "show";
export type WalkStep = NarrateStep & { label?: string };
export type Walk<S extends WalkStep> = {
  kind: WalkKind;
  /** What the controls and RAG call it ("Tour", "Resume walk"). */
  title: string;
  steps: S[];
  /** Shows one step. `alive` turns false once the visitor moved on, so a slow one drops what it hasn't done yet. */
  act: (step: S, i: number, alive: () => boolean) => void | Promise<void>;
  /** Gets the page ready before the first step (opens the window); false ends the walk: there is nothing to show it on. */
  open?: (signal: AbortSignal) => Promise<boolean>;
  /** Before a step's line is spoken again after a pause (its window may have been closed). */
  again?: (step: S) => void;
  paused?: () => void;
  /** However it ended: `through` when it reached the end by itself. */
  ended?: (through: boolean) => void;
  /** Its own window shows the line and the controls, and stays to be browsed afterwards; `of` is what that window shows.
   *  Without it the walk gets the floating controls (WalkHud), and a press on the page pauses it. */
  of?: object;
  /** Typed chat: also puts each line in the log. */
  caption?: (line: string) => void;
};
/** `idle`: the narration is over and only the window's Prev / Next move. */
export type WalkSnap = { kind: WalkKind; title: string; of?: object; i: number; n: number; label: string; line: string; mode: "playing" | "paused" | "idle"; voice: boolean };

/** RAG acting on the page until `until` (epoch ms): the co-pilot treats whatever opens meanwhile as RAG's own doing. */
export const acting = { until: 0 };
/** Marks RAG as acting for the next `ms`. */
export function markActing(ms = 1500) { acting.until = Math.max(acting.until, Date.now() + ms); }

/** Visitor words this soon after a voice walk starts are the tail of the request for it, not an interruption. */
const START_GRACE_MS = 2000;
/** A step gets this long before the co-pilot may react to what it opened. */
const ACT_MS = 4000;

type Run = { kind: WalkKind; ctl: AbortController; nar?: Narration; again: (i: number) => void; replaced: boolean };
let run: Run | null = null;
const snaps = new Map<WalkKind, WalkSnap>(), browse = new Map<WalkKind, (i: number) => void>(), subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** The walk of one kind, for its window; without a kind, the running one that needs the floating controls. */
export function useWalk(kind?: WalkKind): WalkSnap | null {
  return useSyncExternalStore(sub, () => { const s = snaps.get(kind ?? run?.kind ?? "tour"); return s && (kind || !s.of) ? s : null; }, () => null);
}
/** True while a walk runs (paused included). */
export const walkRunning = () => run !== null;
/** True while it is showing steps by itself: nothing else should change the page then. */
export const walkPlaying = () => !!run && snaps.get(run.kind)?.mode === "playing";

/** Starts a walk, replacing the running one. Resolves true once it is on the page, false when `open` found no place. */
export function startWalk<S extends WalkStep>(d: Walk<S>): Promise<boolean> {
  if (run) { run.replaced = true; run.nar?.send("stop"); }
  const voice = liveActive(), at = Date.now(), n = d.steps.length;
  let up!: (ok: boolean) => void, ready: Promise<boolean> | undefined;
  const started = new Promise<boolean>((r) => { up = r; });
  const put = (x: Partial<WalkSnap>) => { snaps.set(d.kind, { ...snaps.get(d.kind)!, ...x }); changed(); };
  const at_ = (i: number) => ({ i, label: d.steps[i].label ?? "", line: d.steps[i].line });
  const tell = (text: string) => { if (voice && !me.replaced) think("walk", `${d.title}: ${text}`); };
  const me: Run = { kind: d.kind, ctl: new AbortController(), again: (i) => d.again?.(d.steps[i]), replaced: false };
  snaps.set(d.kind, { kind: d.kind, title: d.title, of: d.of, n, voice, mode: "playing", ...at_(0) });
  browse.set(d.kind, (i) => put(at_(Math.max(0, Math.min(n - 1, i)))));
  run = me;
  holdRoom(true);
  if (!d.of) stepAside();
  const offs = [
    d.of ? () => {} : listen(),
    voice ? onLive((e) => { if (e.t === "in" && e.text.trim() && Date.now() - at > START_GRACE_MS) me.nar?.send("pause"); }) : () => {},
  ];
  let nowhere = false;
  const open = async () => {
    const ok = d.open ? await d.open(me.ctl.signal).catch(() => false) : true;
    if (!ok && !me.ctl.signal.aborted) { nowhere = true; me.ctl.abort(); }
    up(ok || me.replaced); // a walk replaced while it waited isn't "no window": the newer one answers for itself
    return ok;
  };
  const end = (through: boolean) => {
    offs.forEach((f) => f());
    me.ctl.abort();
    if (run === me) run = null;
    if (d.of && !nowhere && snaps.has(d.kind)) put({ mode: "idle" }); else { snaps.delete(d.kind); changed(); }
    d.ended?.(through);
    hideCursor();
    if (!me.replaced) holdRoom(false); // the chat goes back where it was, unless the next walk needs it aside too
    tell(through ? "finished." : "ended.");
    up(me.replaced);
  };
  const onState = (s: SeqState) => {
    const i = seqIndex(s), was = snaps.get(d.kind)?.mode;
    if (i === null) { if (s.k === "done") end(!s.stopped); return; }
    const mode = s.k === "paused" ? "paused" : "playing";
    put({ ...at_(i), mode });
    if (mode === was) return;
    if (mode === "paused") { hideCursor(); d.paused?.(); tell(`paused at step ${i + 1} of ${n}${d.steps[i].label ? ` (${d.steps[i].label})` : ""}. If the visitor wants to go on, call tour_control resume.`); }
    else tell("running again.");
  };
  me.nar = narrate({
    steps: d.steps, voice, rate: speechRate(), signal: me.ctl.signal, caption: voice ? undefined : d.caption, onState,
    act: async (s, i) => {
      if (!(await (ready ??= open()))) return;
      const alive = () => run === me && !!me.nar && seqIndex(me.nar.state()) === i;
      if (!alive()) return;
      tick();
      markActing(ACT_MS);
      await d.act(s, i, alive);
      markActing(); // what it opened may still be mounting
    },
  });
  return started;
}

/** Pauses, resumes, skips or stops the running walk (tour_control, the floating controls). Returns what happened, for
 *  the voice model and the tool row. */
export function walkControl(action: string): string {
  const r = run, was = r && snaps.get(r.kind);
  if (!r?.nar || !was) return "Nothing is being walked through right now.";
  if (!(TOUR_CONTROLS as readonly string[]).includes(action)) return "Unknown control.";
  if (action === "resume" && was.mode === "paused") { markActing(ACT_MS); r.again(was.i); }
  r.nar.send(action as NarrateControl);
  const s = run === r ? snaps.get(r.kind) : null;
  const where = s ? `step ${s.i + 1} of ${s.n}${s.label ? ` (${s.label})` : ""}` : "";
  switch (action) {
    case "pause": return was.mode === "paused" ? `Already paused at ${where}.` : `Paused at ${where}.`;
    case "resume": return was.mode === "paused" ? `Resumed at ${where}. The site says the lines; add nothing.` : `${was.title} isn't paused.`;
    case "stop": return `Stopped: ${was.title}.`;
    default: return s ? `Moved to ${where}.` : `That was the last step; ${was.title} is over.`;
  }
}
/** Prev / Next in a walk's own window: steps the narration, or once that is over only moves the highlight. */
export function walkBy(kind: WalkKind, dir: 1 | -1) {
  if (run?.kind === kind) walkControl(dir > 0 ? "next" : "back"); else browse.get(kind)?.((snaps.get(kind)?.i ?? 0) + dir);
}
/** The Pause button. */
export const walkToggle = (kind: WalkKind) => { if (run?.kind === kind) walkControl(snaps.get(kind)?.mode === "paused" ? "resume" : "pause"); };
/** Ends the walk of `of` and forgets it (its window closed). A no-op once another walk took the window over. */
export function dropWalk(kind: WalkKind, of?: object) {
  if (of && snaps.get(kind)?.of !== of) return;
  if (run?.kind === kind) run.nar?.send("stop");
  if (snaps.delete(kind)) changed();
}

/** Pauses on the visitor's own moves: a press or wheel outside the controls (wheeling the chat log to read is fine), or
 *  Esc, which stops a walk that is already paused. An Esc that belongs elsewhere (a window the step opened has focus,
 *  the Artboard, a field) still does its own job there and pauses the walk too. Returns the cleanup. */
function listen(): () => void {
  const c = new AbortController(), pause = () => { run?.nar?.send("pause"); };
  const hud = (t: EventTarget | null, also = "") => t instanceof Element && !!t.closest(`.tour-hud${also}`);
  document.addEventListener("pointerdown", (e) => { if (!hud(e.target)) pause(); }, { capture: true, signal: c.signal });
  addEventListener("wheel", (e) => { if (!hud(e.target, ", .agent")) pause(); }, { capture: true, passive: true, signal: c.signal });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (escElsewhere(e, document.querySelector(".tour-hud"))) { pause(); return; } // left to its owner, not consumed
    e.preventDefault(); // the dock and voice mode leave a handled Esc alone
    walkControl(run && snaps.get(run.kind)?.mode === "paused" ? "stop" : "pause");
  }, { capture: true, signal: c.signal });
  return () => c.abort();
}

/** Resolves after `ms`, or as soon as `signal` aborts. */
export const hold = (ms: number, signal?: AbortSignal) => new Promise<void>((r) => {
  const end = () => { clearTimeout(t); signal?.removeEventListener("abort", end); r(); };
  const t = setTimeout(end, ms);
  signal?.addEventListener("abort", end, { once: true });
});
/** Waits for `f` to find something (a window whose chunk is still loading), at most `ms`; null on time or an abort. */
export async function until<T>(f: () => T | null | false | undefined, ms: number, signal: AbortSignal): Promise<T | null> {
  for (const end = performance.now() + ms; !signal.aborted; await hold(50, signal)) {
    const v = f();
    if (v) return v;
    if (performance.now() > end) return null;
  }
  return null;
}
/** Voice mode: waits (bounded) for RAG to start the one-sentence intro it gives after the tool result, so the first
 *  step's line queues behind it (say() waits for quiet) instead of racing it. */
export function introStarted(signal: AbortSignal, max = 3000): Promise<void> {
  if (!liveActive()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { off(); clearTimeout(t); signal.removeEventListener("abort", done); resolve(); };
    const off = onLive((e) => { if (e.t === "out" && e.text.trim()) done(); });
    const t = setTimeout(done, max);
    signal.addEventListener("abort", done, { once: true });
  });
}

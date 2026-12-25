import { useSyncExternalStore } from "react";
import type { CodeWalk } from "@/lib/agent/code";
import { place, windowEl } from "../windows/stack";
import { liveActive, onLive, think } from "./live";
import { narrate, type Narration } from "./narrate";

/** Code walk's driver: opens the code window on a walk the server built, then narrates it one step per range (the
 *  range scrolls into view and glows, then its line is spoken by the live voice, or only captioned without one). A
 *  module store like ./cursor (one walk per page): the window reads the active step from it and steers it with
 *  Prev / Next / Pause. Talking over a line pauses the walk; closing the window, a newer walk or the end of voice mode
 *  ends it. Afterwards the window stays, and Prev / Next just move the glow. */

/** `playing`: the narration is running. `paused`: held at `step` (the visitor spoke or pressed Pause). `idle`: no
 *  narration (finished, stopped or never started); the buttons only browse. */
export type WalkSnap = { walk: CodeWalk | null; step: number; mode: "playing" | "paused" | "idle" };

const NONE: WalkSnap = { walk: null, step: 0, mode: "idle" };
let cur: WalkSnap = NONE;
let run: { ctl: AbortController; n?: Narration } | null = null; // the narration in flight
const subs = new Set<() => void>();
const set = (next: Partial<WalkSnap>) => { cur = { ...cur, ...next }; subs.forEach((f) => f()); };

/** The walk's state for the code window. */
export function useCodeWalk(): WalkSnap {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur, () => NONE);
}

/** True under reduced motion or performance mode: scrolls are instant and nothing animates. Shared with ./resumeWalk,
 *  as are hold and introStarted below. */
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
/** Resolves after `ms`, or as soon as `signal` aborts. */
export const hold = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  // the listener goes when the time is up too: mounted() polls through dozens of holds on one walk's signal
  const end = () => { clearTimeout(t); signal.removeEventListener("abort", end); r(); };
  const t = setTimeout(end, ms);
  signal.addEventListener("abort", end, { once: true });
});

/** The code window once it has mounted (its chunk loads on first use), or null after ~4 s or an abort. */
async function mounted(signal: AbortSignal): Promise<HTMLElement | null> {
  for (let i = 0; i < 80 && !signal.aborted; i++) {
    const el = windowEl("code");
    if (el) return el;
    await hold(50, signal);
  }
  return null;
}

/** Voice mode: waits (bounded) for RAG to start the one-sentence intro it gives after the tool result, so the first
 *  step's line queues behind it (say() waits for quiet) instead of racing it. */
export function introStarted(signal: AbortSignal, max = 3000): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { off(); clearTimeout(t); signal.removeEventListener("abort", done); resolve(); };
    const off = onLive((e) => { if (e.t === "out" && e.text.trim()) done(); });
    const t = setTimeout(done, max);
    signal.addEventListener("abort", done, { once: true });
  });
}

/** Stops the narration in flight without a word to the session (its own state changes are ignored once `run` is
 *  cleared); true when there was one. */
function halt(): boolean {
  const r = run;
  run = null;
  r?.ctl.abort();
  return !!r;
}

/** Opens the code window on `walk` (through `open`, the site's openCode) and narrates it. A window that wasn't open
 *  yet is placed right and large; one the visitor already arranged stays where they put it. Replaces a running walk. */
export function startCodeWalk(walk: CodeWalk, open: (walk: CodeWalk) => void) {
  halt();
  const ctl = new AbortController(), me: NonNullable<typeof run> = { ctl };
  run = me;
  const fresh = !windowEl("code");
  const voice = liveActive();
  let opened = false; // the opening (wait for the window, place it, let the intro start) happens once, not on a "back" to step one
  set({ walk, step: 0, mode: "playing" });
  open(walk);
  /** Tells the voice session where the walk stands, so RAG can answer "keep going" truthfully. */
  const note = (text: string) => think("code", `Code walk of ${walk.path}: ${text}`);
  me.n = narrate({
    steps: walk.steps.map((s) => ({ ...s, line: s.say })),
    voice,
    signal: ctl.signal,
    act: async (_step, i) => {
      if (!opened) {
        opened = true;
        const el = await mounted(ctl.signal);
        if (!el) return ctl.abort(); // the window never opened (or was closed at once): nothing to narrate over
        if (fresh) place(el, "right", "large");
        if (voice) await introStarted(ctl.signal);
      }
      if (ctl.signal.aborted) return;
      set({ step: i }); // the window scrolls to the range and glows it
      await hold(calm() ? 0 : 350, ctl.signal); // let the scroll land before the line starts
    },
    onState: (s) => {
      if (run !== me) return;
      const mode = s.k === "paused" ? "paused" : s.k === "done" ? "idle" : "playing";
      if (mode === cur.mode) return;
      if (mode === "paused") note(`paused at step ${s.k === "paused" ? s.i + 1 : 1} of ${walk.steps.length}. The visitor can press Resume or Next in the code window to carry on.`);
      else if (mode === "idle") note("finished. The code window stays open.");
      else if (cur.mode === "paused") note("running again.");
      set({ mode });
    },
  });
  void me.n.done.then(() => { if (run === me) { run = null; set({ mode: "idle" }); } });
}

/** Prev / Next from the window. During a narration it steps the narration (the line is spoken); otherwise it only
 *  moves the glow. */
export function walkTo(walk: CodeWalk, dir: 1 | -1) {
  if (cur.walk !== walk) set({ walk, step: 0, mode: "idle" }); // a window showing a walk this store never ran
  if (run?.n) { run.n.send(dir > 0 ? "next" : "back"); return; }
  set({ step: Math.max(0, Math.min(walk.steps.length - 1, cur.step + dir)) });
}

/** Pause or resume the running narration (the window's Pause button). */
export function toggleCodeWalk() {
  run?.n?.send(cur.mode === "paused" ? "resume" : "pause");
}

/** Ends `walk`'s narration and forgets it: its window closed, or a newer walk took the window over. A no-op for any
 *  other walk, so the old window's cleanup can't stop the walk that replaced it. */
export function endCodeWalk(walk: CodeWalk) {
  if (cur.walk !== walk) return;
  if (halt()) think("code", `Code walk of ${walk.path}: ended, the code window was closed.`);
  cur = NONE;
  subs.forEach((f) => f());
}

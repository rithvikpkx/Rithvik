import { useSyncExternalStore } from "react";
import type { ResumeWalk } from "@/lib/agent/resume-walk";
import { place, windowEl } from "../windows/stack";
import { calm, hold, introStarted } from "./codeWalk";
import { liveActive, think } from "./live";
import { narrate, type Narration } from "./narrate";

/** Resume walk's driver, the code walk's twin (./codeWalk): opens the resume window, then narrates a walk the server
 *  built, one step per part of the resume (the part glows and scrolls into view, then its line is spoken by the live
 *  voice, or only captioned without one). A module store (one walk per page): the resume window's walk bar reads the
 *  active step from it and steers it with Prev / Next / Pause. Talking over a line pauses the walk; closing the window,
 *  a newer walk or the end of voice mode ends it. Afterwards the bar stays, and Prev / Next just move the glow. */

/** `playing`: the narration is running. `paused`: held at `step` (the visitor spoke or pressed Pause). `idle`: no
 *  narration (finished, stopped or never started); the buttons only browse. */
export type ResumeSnap = { walk: ResumeWalk | null; step: number; mode: "playing" | "paused" | "idle" };

const NONE: ResumeSnap = { walk: null, step: 0, mode: "idle" };
let cur: ResumeSnap = NONE;
let run: { ctl: AbortController; n?: Narration } | null = null; // the narration in flight
const subs = new Set<() => void>();
const set = (next: ResumeSnap) => { cur = next; subs.forEach((f) => f()); };

/** The walk's state for the resume window's walk bar. */
export function useResumeWalk(): ResumeSnap {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur, () => NONE);
}

/** Tells the voice session where the walk stands, so RAG can answer "keep going" truthfully. */
const note = (text: string) => think("resume", `Resume walk: ${text}`);

/** The resume window once it has mounted (its chunk loads on first use), or null when none appears within ~3 s (a
 *  page that shows the resume inline, like recruiter mode, has none) or on an abort. */
async function windowUp(signal: AbortSignal): Promise<HTMLElement | null> {
  for (let i = 0; i < 60 && !signal.aborted; i++) {
    const el = windowEl("resume");
    if (el) return el;
    await hold(50, signal);
  }
  return null;
}

/** Waits (at most ~3 s) for the window's resume to paint: until then it shows a wireframe (aria-busy). A resume still
 *  loading after that is not waited for: the walk starts, and the glow joins in when the page arrives. */
async function painted(el: HTMLElement, signal: AbortSignal) {
  for (let i = 0; i < 60 && el.querySelector("[aria-busy]") && !signal.aborted; i++) await hold(50, signal);
}

/** Stops the narration in flight without a word to the session (its own state changes are ignored once `run` is
 *  cleared); true when there was one. */
function halt(): boolean {
  const r = run;
  run = null;
  r?.ctl.abort();
  return !!r;
}

/** Opens the resume window (through `open`, the site's openResume) and narrates `walk` over it. A window that wasn't
 *  open yet is moved to the right, clear of the chat; one the visitor already arranged stays put. Replaces a running
 *  walk. Resolves true once the window is up, false when there is none to walk over (nothing is narrated then), so the
 *  caller can tell the voice which it was. */
export function startResumeWalk(walk: ResumeWalk, open: () => void): Promise<boolean> {
  halt();
  const ctl = new AbortController(), me: NonNullable<typeof run> = { ctl };
  run = me;
  let up!: (ok: boolean) => void;
  const started = new Promise<boolean>((r) => { up = r; });
  const fresh = !windowEl("resume");
  const voice = liveActive();
  let opened = false; // the opening (wait for the window, place it, let the intro start) happens once, not on a "back" to step one
  set({ walk, step: 0, mode: "playing" });
  open();
  me.n = narrate({
    steps: walk.steps.map((s) => ({ ...s, line: s.say })),
    voice,
    signal: ctl.signal,
    act: async (_step, i) => {
      if (!opened) {
        opened = true;
        const el = await windowUp(ctl.signal);
        up(!!el || run !== me); // a walk replaced while it waited isn't "no window": the newer one answers for itself
        if (!el) { if (run === me) set(NONE); return ctl.abort(); } // no window on this page: nothing to narrate over
        if (fresh) place(el, "right");
        await painted(el, ctl.signal);
        if (voice) await introStarted(ctl.signal);
      }
      if (ctl.signal.aborted) return;
      set({ ...cur, step: i }); // the walk bar scrolls to the part and glows it
      await hold(calm() ? 0 : 350, ctl.signal); // let the scroll land before the line starts
    },
    onState: (s) => {
      if (run !== me || cur.walk !== walk) return;
      const mode = s.k === "paused" ? "paused" : s.k === "done" ? "idle" : "playing";
      if (mode === cur.mode) return;
      if (mode === "paused") note(`paused at step ${s.k === "paused" ? s.i + 1 : 1} of ${walk.steps.length}. The visitor can press Resume or Next under the resume to carry on.`);
      else if (mode === "idle") note("finished. The resume stays open.");
      else if (cur.mode === "paused") note("running again.");
      set({ ...cur, mode });
    },
  });
  void me.n.done.then(() => {
    up(false); // a walk stopped before its window came up (a no-op once it has resolved)
    if (run === me) { run = null; if (cur.walk === walk) set({ ...cur, mode: "idle" }); }
  });
  return started;
}

/** Prev / Next from the walk bar. During a narration it steps the narration (the line is spoken); otherwise it only
 *  moves the glow. */
export function resumeWalkTo(dir: 1 | -1) {
  const walk = cur.walk;
  if (!walk) return;
  if (run?.n) { run.n.send(dir > 0 ? "next" : "back"); return; }
  set({ ...cur, step: Math.max(0, Math.min(walk.steps.length - 1, cur.step + dir)) });
}

/** Pause or resume the running narration (the walk bar's Pause button). */
export function toggleResumeWalk() {
  run?.n?.send(cur.mode === "paused" ? "resume" : "pause");
}

/** Ends `walk`'s narration and forgets it: the resume window closed, or the visitor dismissed the walk bar. A no-op for
 *  any other walk, so a stale cleanup can't stop the walk that replaced it. */
export function endResumeWalk(walk: ResumeWalk) {
  if (cur.walk !== walk) return;
  if (halt()) note("ended by the visitor.");
  set(NONE);
}

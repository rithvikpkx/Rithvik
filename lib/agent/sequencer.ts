/** The narration sequencer: one reducer that steps through a list of narrated steps (act, then speak), shared by
 *  Showrunner tours, Code walk and Whiteboard. Each step first runs its action (scroll, open, glow a range, reveal a
 *  box), then its line is spoken (voice) or captioned (typed). The visitor can pause (talking over it, a click, Esc),
 *  resume, skip either way or stop. components/site/agent/narrate.ts drives it on the page. Pure, so every transition
 *  tests under plain node. */

/** `acted` on a paused step: its action already ran, so resuming only re-speaks the line. */
export type SeqState =
  | { k: "idle" }
  | { k: "acting"; i: number }
  | { k: "speaking"; i: number }
  | { k: "paused"; i: number; acted: boolean }
  | { k: "done"; stopped: boolean };

/** What can happen. The page's own completions carry the step index they belong to, so a late one from a step the
 *  visitor already skipped is ignored. `dropped` (the line never started) moves on like `spoken`: the voice lost the
 *  line, not the visitor's interest. */
export type SeqEvent =
  | { t: "start" }
  | { t: "acted"; i: number } | { t: "spoken"; i: number } | { t: "dropped"; i: number } | { t: "interrupted"; i: number }
  | { t: "pause" } | { t: "resume" } | { t: "next" } | { t: "back" } | { t: "stop" };

export const IDLE: SeqState = { k: "idle" };

/** The step index a state is at, or null for idle and done. */
export const seqIndex = (s: SeqState): number | null => (s.k === "idle" || s.k === "done" ? null : s.i);

/** Running a step from its action: the next step's action, or done past the last one. */
const actAt = (i: number, n: number): SeqState => (i < n ? { k: "acting", i } : { k: "done", stopped: false });

/** The next state for event `e` over `n` steps. Unknown or stale events leave the state as it is (same object), so a
 *  caller can tell nothing changed. Pausing keeps the index; resuming re-speaks the line but never re-runs an action
 *  that already happened; next and back run the target step's action (back stops at the first step). */
export function seqStep(s: SeqState, e: SeqEvent, n: number): SeqState {
  if (e.t === "stop") return s.k === "done" ? s : { k: "done", stopped: true };
  if (e.t === "start") return s.k === "idle" || s.k === "done" ? actAt(0, n) : s;
  if (s.k === "idle" || s.k === "done") return s;
  const i = s.i;
  switch (e.t) {
    case "acted":
      if (e.i !== i) return s;
      if (s.k === "acting") return { k: "speaking", i };
      return s.k === "paused" && !s.acted ? { ...s, acted: true } : s; // paused mid-action: it finished meanwhile
    case "spoken":
    case "dropped":
      return s.k === "speaking" && e.i === i ? actAt(i + 1, n) : s;
    case "interrupted":
      return s.k === "speaking" && e.i === i ? { k: "paused", i, acted: true } : s;
    case "pause":
      return s.k === "paused" ? s : { k: "paused", i, acted: s.k === "speaking" };
    case "resume":
      return s.k === "paused" ? (s.acted ? { k: "speaking", i } : { k: "acting", i }) : s;
    case "next":
      return actAt(i + 1, n);
    case "back":
      return { k: "acting", i: Math.max(0, i - 1) };
  }
  return s;
}

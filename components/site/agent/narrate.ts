import { IDLE, seqStep, type SeqEvent, type SeqState } from "@/lib/agent/sequencer";
import { estSpeechMs } from "@/lib/voice-say";
import { liveActive, liveHold, onLive, say, waitSpoken } from "./live";
import { onHold } from "./stop";

/** The narration driver: runs a list of steps through the sequencer (lib/agent/sequencer) on the page. Each step's
 *  action runs (the caller's act: scroll, open, glow a code range, reveal a box), then its line is spoken by the live
 *  voice (say, then waitSpoken) or, in typed chat, captioned and held for about as long as it would take to say. Tours,
 *  Code walk and the Whiteboard all use it; what a step is and does stays theirs.
 *
 *  Control: send("pause" | "resume" | "next" | "back" | "stop"), e.g. from a HUD, Esc, or the visitor talking (the
 *  voice reports an interruption by itself and the sequencer pauses). Resuming re-speaks the line without redoing its
 *  action. It stops when `signal` aborts or voice mode ends. */

/** A narrated step: at least its line. Callers add what their act() needs (a section id, a code range, a box). */
export type NarrateStep = { line: string };

/** Outside controls (the page's completions are the driver's own business). */
export type NarrateControl = "pause" | "resume" | "next" | "back" | "stop";

export type NarrateOpts<S extends NarrateStep> = {
  steps: readonly S[];
  /** Runs step `i`'s action; may be async. Not run again when a paused step resumes. A throw is logged and skipped. */
  act: (step: S, i: number) => void | Promise<void>;
  /** Speak through the live voice (true) or caption only (false). Default: whether voice mode is on. */
  voice?: boolean;
  /** Shows a step's line as it starts (typed chat's caption; voice may show it too, as Code walk does). */
  caption?: (line: string, i: number) => void;
  /** The voice speed slider (1 = normal), for the speech estimate. */
  rate?: number;
  /** Every state change: for a HUD, and for side effects such as telling the session a tour paused. */
  onState?: (s: SeqState) => void;
  /** Aborting it stops the narration. */
  signal?: AbortSignal;
};

/** A running narration: `send` steers it, `state` reads it, `done` resolves with the final state. */
export type Narration = { send: (c: NarrateControl) => void; state: () => SeqState; done: Promise<SeqState> };

/** Typed chat holds even a short caption this long, so it can be read. */
const MIN_CAPTION_MS = 1500;

/** Resolves after `ms`, or as soon as `signal` aborts. */
const hold = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  const t = setTimeout(r, ms);
  signal.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true });
});

/** Starts narrating `o.steps` from the first one. */
export function narrate<S extends NarrateStep>(o: NarrateOpts<S>): Narration {
  const n = o.steps.length, voice = o.voice ?? liveActive(), rate = o.rate ?? 1;
  let st: SeqState = IDLE;
  let wake: (() => void) | null = null; // ends the loop's wait while paused
  let line: AbortController | null = null; // the line in flight; an outside control makes it moot
  const busy = voice ? liveHold() : () => {}; // acting or speaking is RAG talking: voice mode's quiet clock waits

  /** Moves the sequencer; true when the state changed. */
  const dispatch = (e: SeqEvent): boolean => {
    const next = seqStep(st, e, n);
    if (next === st) return false;
    st = next;
    busy(st.k === "acting" || st.k === "speaking");
    o.onState?.(st);
    return true;
  };
  const send = (c: NarrateControl) => {
    if (!dispatch({ t: c })) return;
    line?.abort(); // whatever the line was waiting for belongs to the old state
    wake?.();
  };
  const stop = () => send("stop");
  o.signal?.addEventListener("abort", stop, { once: true });
  const offLive = voice ? onLive((e) => { if (e.t === "ended") stop(); }) : () => {};
  const offStop = onHold(send); // the visitor said stop (or pause)

  /** Speaks or captions one line; how it ended, for the sequencer. */
  const speak = async (text: string, i: number, signal: AbortSignal): Promise<"spoken" | "dropped" | "interrupted"> => {
    o.caption?.(text, i);
    const est = estSpeechMs(text, rate);
    if (voice && await say(text, { signal })) { // say waits for RAG to finish its own sentence first
      const r = await waitSpoken(est, signal, text);
      return r === "done" ? "spoken" : r;
    }
    if (signal.aborted) return "dropped"; // an outside control moved on; the loop ignores this
    if (voice && !liveActive()) { stop(); return "dropped"; } // voice mode is gone: the narration ends with it
    // typed chat, or a voice that took no line (its instructions budget is spent): keep caption pace, so the steps'
    // actions never race through back to back
    await hold(Math.max(MIN_CAPTION_MS, est), signal);
    return "spoken";
  };

  const loop = async (): Promise<SeqState> => {
    if (o.signal?.aborted) dispatch({ t: "stop" }); else dispatch({ t: "start" });
    while (st.k !== "done") {
      const cur = st;
      if (cur.k === "idle" || cur.k === "paused") { await new Promise<void>((r) => { wake = r; }); wake = null; continue; }
      const i = cur.i, step = o.steps[i];
      if (cur.k === "acting") {
        try { await o.act(step, i); } catch (err) { console.warn("[narrate] step action failed", i, err); }
        dispatch({ t: "acted", i }); // ignored if the visitor skipped on meanwhile
        continue;
      }
      const ctl = (line = new AbortController());
      const r = await speak(step.line, i, ctl.signal);
      line = null;
      if (!ctl.signal.aborted) dispatch({ t: r, i }); // an outside control already moved the state
    }
    offLive(); offStop();
    o.signal?.removeEventListener("abort", stop);
    return st;
  };

  return { send, state: () => st, done: loop() };
}

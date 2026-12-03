/** GPT-Live standby for voice mode, as pure logic: the session settings (from env, clamped to the documented ranges)
 *  and a small reducer that tracks resting / waking and measures how long the first reply takes after each wake.
 *  Docs: https://developers.openai.com/api/docs/guides/live-conversations ("Managing idle sessions"). */

/** Defaults: 20 s of quiet before standby; a wake threshold a little above the API's 0.5 so room noise stays asleep. */
export const IDLE_S = 20;
export const WAKE_VAD = 0.6;
/** How long the "Waking up" chip stays after a resume. */
export const WAKING_MS = 1500;
/** Wake samples kept in memory for a later dashboard. */
export const KEEP = 10;

/** The `session` fields for standby: `wake_policy` (speech, vad 0..1) and `idle_timeout_s` (whole seconds, 5..60).
 *  Bad or missing env values fall back to the defaults; out-of-range ones are clamped. */
export function standbySession(idle?: string, vad?: string): { wake_policy: { type: "speech"; vad_threshold: number }; idle_timeout_s: number } {
  const i = Number(idle), v = Number(vad);
  const idleS = idle && Number.isFinite(i) ? Math.min(60, Math.max(5, Math.round(i))) : IDLE_S;
  const vadT = vad && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : WAKE_VAD;
  return { wake_policy: { type: "speech", vad_threshold: vadT }, idle_timeout_s: idleS };
}

/** starting: connected, not yet woken (with a speech wake policy the session begins in standby, but the visitor just
 *  opened voice mode, so the UI says "go ahead" rather than "resting"); awake; resting (paused); waking (just resumed). */
export type Rest = "starting" | "awake" | "resting" | "waking";
/** One wake: ms from the wake to RAG's first output, and ms from the visitor's last words to it (null if no transcript
 *  arrived), so the speaking time inside `ms` can be told apart from the real wait. `first` = the session's first wake. */
export type WakeSample = { ms: number; gapMs: number | null; first: boolean };
export type Standby = { rest: Rest; wokeAt: number | null; heardAt: number | null; first: boolean };
export type StandbyEvent = "paused" | "resumed" | "input" | "output" | "settled";

/** A fresh session's standby state. */
export const standby = (): Standby => ({ rest: "starting", wokeAt: null, heardAt: null, first: true });

/** Applies one event at time `at` (ms) and returns the next state, plus a sample when a wake got its first reply.
 *  `input` while still resting or starting counts as the wake too, in case a resume event never arrives. */
export function standbyStep(s: Standby, e: StandbyEvent, at: number): { s: Standby; sample?: WakeSample } {
  switch (e) {
    case "paused": // a wake that never got a reply (noise, a cough) is dropped, not counted
      return { s: { ...s, rest: "resting", wokeAt: null, heardAt: null } };
    case "resumed":
      if (s.rest === "starting") return { s: { ...s, rest: "awake", wokeAt: at, heardAt: null } };
      if (s.rest === "resting") return { s: { ...s, rest: "waking", wokeAt: at, heardAt: null, first: false } };
      return { s }; // already awake: a duplicate resume must not restart the clock
    case "input": {
      const woke = s.rest === "starting" || s.rest === "resting" ? standbyStep(s, "resumed", at).s : s;
      return { s: woke.wokeAt === null ? woke : { ...woke, heardAt: at } };
    }
    case "output": {
      const rest: Rest = s.rest === "resting" || s.rest === "starting" ? "awake" : s.rest;
      if (s.wokeAt === null) return { s: { ...s, rest } };
      const sample: WakeSample = { ms: Math.max(0, at - s.wokeAt), gapMs: s.heardAt === null ? null : Math.max(0, at - s.heardAt), first: s.first };
      return { s: { rest, wokeAt: null, heardAt: null, first: false }, sample };
    }
    case "settled":
      return { s: s.rest === "waking" ? { ...s, rest: "awake" } : s };
  }
}

/** Appends a sample, keeping the newest KEEP. */
export const keepSample = (list: readonly WakeSample[], x: WakeSample): WakeSample[] => [...list, x].slice(-KEEP);

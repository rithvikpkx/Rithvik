/** The living site's pure half (components/site/agent/pulse.ts is the DOM half): RAG's mood read from its own last
 *  words, the hold that keeps a mood from flickering, the smoothing and the limiter that keep the page from strobing,
 *  and the rollout gate's decision. No DOM and no imports: unit-tested in mood.test.ts. The mood is judged locally;
 *  a later source (the voice backend's own decisions) only has to return the same `Mood`. */

export type Mood = { excite: number; think: number };
export type MoodLabel = "excited" | "thinking" | "";

/** How much of the transcript's tail counts: about one spoken sentence. */
export const MOOD_TAIL = 80;
const SUPERLATIVE = /\b(love[sd]?|amazing|awesome|incredible|fantastic|brilliant|excit(?:ed|ing)|favou?rite|fastest|best|biggest|proud(?:est)?|wow|huge)\b/i;
const FIGURE = /\d[\d,.]*\s?(?:%|(?:percent|x|ms|k|fps|gb|mb|seconds?|minutes?|hours?|days?|weeks?|months?|years?|times|users?|million|billion)\b)/i;
const THINKING = /\b(hmm+|let me|let's see|one sec(?:ond)?|checking|hold on|give me a (?:sec|second|moment)|just a (?:sec|second|moment))\b/i;

/** RAG's mood from the last ~80 characters it said and the voice phase, each side 0..1. "!", a superlative, a figure
 *  with a unit or % and a tool call that just worked raise excitement; "hmm", "let me", "one sec", "checking" and
 *  the thinking phase raise thinking. */
export function moodOf(text: string, phase: string, toolOk = false): Mood {
  const tail = text.slice(-MOOD_TAIL);
  const excite = (tail.includes("!") ? 0.55 : 0) + (SUPERLATIVE.test(tail) ? 0.45 : 0) + (FIGURE.test(tail) ? 0.3 : 0) + (toolOk ? 0.4 : 0);
  const think = (THINKING.test(tail) ? 0.6 : 0) + (phase === "thinking" ? 0.6 : 0);
  return { excite: Math.min(1, excite), think: Math.min(1, think) };
}

const LABEL_AT = 0.4; // a side weaker than this is no mood at all

/** The one word a mood shows as (`data-rag-mood`): the stronger side once it is clear, excitement on a tie. */
export function moodLabel(m: Mood): MoodLabel {
  return m.excite >= LABEL_AT && m.excite >= m.think ? "excited" : m.think >= LABEL_AT ? "thinking" : "";
}

export const MOOD_HOLD_MS = 400;
export type MoodHold = { label: MoodLabel; want: MoodLabel; since: number };
/** A fresh hold: no mood shown, none wanted. */
export const moodHold = (): MoodHold => ({ label: "", want: "", since: 0 });

/** One step of the label's hysteresis: a different label must be wanted for MOOD_HOLD_MS without a break before it
 *  shows, so a mood never flickers between words. Returns the same object when nothing changed. */
export function holdMood(h: MoodHold, want: MoodLabel, now: number): MoodHold {
  if (want !== h.want) return { label: h.label, want, since: now };
  if (want === h.label || now - h.since < MOOD_HOLD_MS) return h;
  return { label: want, want, since: now };
}

/** True when a tool's result text says it worked (the server answers "Rejected…" otherwise). */
export function toolWorked(result: string): boolean {
  const r = result.trim();
  return r !== "" && !/^rejected\b/i.test(r);
}

const PULSE_TOOLS = new Set(["operate", "switch_design"]);
/** True for the tools whose success is worth a pulse: working one of the site's toys, or switching the look. */
export const firesPulse = (name: string) => PULSE_TOOLS.has(name);

export const ATTACK_MS = 110; // how fast the shown level rises toward a louder voice
export const RELEASE_MS = 280; // and falls after it: under 2% left one second into silence
export const MOOD_MS = 450; // moods drift, they never snap
export const PULSE_MS = 450; // a pulse's decay

/** Exponential approach: `from` moved toward `to` over `dtMs` with time constant `tauMs`. */
export function follow(from: number, to: number, dtMs: number, tauMs: number): number {
  return from + (to - from) * (1 - Math.exp(-Math.max(0, dtMs) / tauMs));
}

export const LEVEL_FLOOR = 0.03; // the analyser's noise floor: below it the page stays perfectly still
export const LEVEL_FULL = 0.5; // ordinary speech peaks about here, so it uses the whole range

/** The level a look should show for the analyser's raw output level under a mood: gated at the noise floor and
 *  stretched so ordinary speech fills 0..1, then a little brighter when excited and dimmer while thinking. */
export function shapeLevel(raw: number, m: Mood): number {
  const level = Math.max(0, (raw - LEVEL_FLOOR) / (LEVEL_FULL - LEVEL_FLOOR));
  return Math.min(1, level * (1 + 0.3 * m.excite - 0.4 * m.think));
}

/** The attack time under a mood: quicker when excited, slower while thinking. */
export function attackMs(m: Mood): number {
  return ATTACK_MS * (1 - 0.3 * m.excite + m.think);
}

/** The most a shown value may move per millisecond: a full swing takes at least 200 ms. Every look's voice effect is
 *  capped at 15% of the effect it touches, so brightness moves under 7.5% per 100 ms: inside the 10% flash limit. */
export const MAX_SLEW = 0.005;
const MAX_STEP_MS = 50; // a stalled frame (a hidden tab coming back) must not let a value jump

/** `from` moved toward `to`, no faster than `rate` per ms: the no-strobe guard every shown value goes through. */
export function slew(from: number, to: number, dtMs: number, rate = MAX_SLEW): number {
  const d = Math.min(MAX_STEP_MS, Math.max(0, dtMs)) * rate;
  return to > from ? Math.min(to, from + d) : Math.max(to, from - d);
}

/** The rollout gate's decision: `?living=1` or `?living=0` wins, then the stored choice, then the default. */
export function livingFrom(param: string | null, stored: string | null, dflt: boolean): boolean {
  const pick = param === "1" || param === "0" ? param : stored;
  return pick === "1" ? true : pick === "0" ? false : dflt;
}

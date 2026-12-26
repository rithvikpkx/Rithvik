/** Speech-done detection for lines RAG is told to say mid-session. GPT-Live sends no "playback finished" event, so
 *  the page decides from the output level, with the transcript as a backup (components/site/agent/live.ts samples
 *  them every ~100 ms and asks spokenDone). Pure: no DOM, no timers, so it tests under plain node. */

/** An append's content cap: about 375 tokens, under GPT-Live's 500-token limit per append. */
export const MAX_APPEND = 1500;
/** Room the <say>…</say> wrapper takes inside MAX_APPEND, so a long line is cut before its closing tag, never after. */
export const SAY_WRAP = "<say></say>".length;

export const LOUD = 0.04;          // output level above this: the voice is audible (livePhase's "speaking")
export const MIC_LOUD = 0.12;      // mic level above this: the visitor is talking (livePhase's "listening")
export const SILENT_MS = 600;      // done needs the output quiet this long...
export const NO_DELTA_MS = 900;    // ...and no output transcript for this long
export const MIC_MS = 300;         // the mic loud this long is an interruption
export const START_MS = 5000;      // nothing audible by now: the line was dropped
export const CAP_SLACK_MS = 4000;  // hard cap: twice the estimate plus this
export const WORDS_PER_S = 2.6;    // conversational speech at 1x

/** One look at the session: when (ms, any monotonic clock), the output and mic levels (0..1), and whether a
 *  transcript delta arrived since the last sample ("in" from the visitor wins over "out" from RAG). */
export type SaySample = { at: number; out: number; mic: number; delta?: "in" | "out" };
/** How a line ended: spoken through, talked over by the visitor, or never started. */
export type SpokenResult = "done" | "interrupted" | "dropped";

/** Roughly how long `text` takes to say at `rate` (the voice speed slider, 1 = normal), in ms. */
export function estSpeechMs(text: string, rate = 1): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const r = Number.isFinite(rate) && rate > 0 ? rate : 1;
  return Math.round((words / WORDS_PER_S / r) * 1000);
}

/** Decides a line's fate from the samples taken since it was sent at `start` (default: the first sample); null means
 *  keep waiting. Interrupted: a visitor transcript delta, or the mic loud for MIC_MS. Dropped: nothing audible (no loud
 *  output, no output delta) within START_MS. Done: it started, the output has been quiet for SILENT_MS with no output
 *  delta for NO_DELTA_MS, and at least half the estimate has passed. Past the hard cap (2 x est + CAP_SLACK_MS) it is
 *  done if it ever started, else dropped. */
export function spokenDone(samples: readonly SaySample[], now: number, est: number, start = samples[0]?.at ?? now): SpokenResult | null {
  let started = false, lastLoud = -Infinity, lastOut = -Infinity;
  let micFrom: number | null = null; // start of the current run of loud mic samples
  for (const x of samples) {
    if (x.delta === "in") return "interrupted";
    if (x.mic > MIC_LOUD) {
      micFrom ??= x.at;
      if (x.at - micFrom >= MIC_MS) return "interrupted";
    } else micFrom = null;
    if (x.out > LOUD) { started = true; lastLoud = x.at; }
    if (x.delta === "out") { started = true; lastOut = x.at; }
  }
  const age = now - start, cap = 2 * Math.max(0, est) + CAP_SLACK_MS;
  if (!started) return age >= Math.min(START_MS, cap) ? "dropped" : null;
  if (age >= cap) return "done";
  return now - lastLoud >= SILENT_MS && now - lastOut >= NO_DELTA_MS && age >= est / 2 ? "done" : null;
}

const wordSet = (t: string) => new Set(t.normalize("NFKD").toLowerCase().match(/[a-z0-9]+/g) ?? []);
/** Whether RAG broke `line` off: under 60% of its words were heard (`heard` is the output transcript since it was sent).
 *  A word said over RAG ("stop") makes it break off, and is sometimes never transcribed. No transcript proves nothing. */
export function cutShort(line: string, heard: string): boolean {
  const want = wordSet(line), got = wordSet(heard);
  return got.size > 0 && [...want].filter((w) => got.has(w)).length < want.size * 0.6;
}

/** Angle brackets and their look-alikes (fullwidth, small, CJK, math and single guillemets), control characters (C0,
 *  DEL, C1), line and paragraph separators, and bidi controls: anything that could close a tag or hide text. */
const UNSAFE = /[<>\uFF1C\uFF1E\uFE64\uFE65\u3008\u3009\u27E8\u27E9\u2039\u203A\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;

/** A line made safe to wrap in <say>…</say>: angle brackets (and look-alikes) and control characters become spaces
 *  (page or model text can never close the tag or smuggle markup), whitespace collapses, and it is cut to fit
 *  MAX_APPEND with the tags. */
export function sayContent(text: string): string {
  return text.replace(UNSAFE, " ").replace(/\s+/g, " ").trim().slice(0, MAX_APPEND - SAY_WRAP).trim();
}

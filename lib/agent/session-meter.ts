/** X-ray's meter: this voice conversation's own numbers, kept in the tab and never stored. A pure reducer (meterStep)
 *  over what the live session does (components/site/agent/live.ts feeds it: the start, transcript deltas, tool calls,
 *  the backend at work, session.usage.updated when the server sends it), plus a one-per-page module store. The browser
 *  sends a snapshot (meterNow) with show_xray; the server clamps it (lib/agent/xray clampMeter) before any of it reaches
 *  a prompt. Pure (no "@/" imports) so node:test can load it. */

/** What show_xray reports. `backendCalls` is an estimate (bursts of backend activity); `contextRatio` is 0 when the
 *  session never said. */
export type Meter = { seconds: number; toolCalls: number; replyGapMs: number; toolMsP50: number; contextRatio: number; backendCalls: number };

export type MeterState = {
  startedAt: number | null;
  /** Billed seconds from session.usage.updated, when it carries them (else the wall clock since the start counts),
   *  summed over the sessions of this conversation: `usageBase` is what earlier ones (before a voice swap) billed, and
   *  `usageRaw` the current session's own count. */
  usageSeconds: number | null;
  usageBase: number;
  usageRaw: number;
  contextRatio: number | null;
  tools: number;
  toolMs: number[];
  gaps: number[];
  /** The visitor's last transcribed words, waiting for RAG's first reply after them (the reply gap). */
  heard: { at: number; endMs?: number } | null;
  backend: number;
  backendAt: number;
};

export type MeterEvent =
  | { t: "start"; at: number } // a new conversation (a voice swap keeps the meter)
  | { t: "in"; at: number; endMs?: number }
  | { t: "out"; at: number; startMs?: number }
  | { t: "tool"; ms: number }
  | { t: "backend"; at: number }
  | { t: "usage"; seconds?: number; ratio?: number };

export const METER_IDLE: MeterState = { startedAt: null, usageSeconds: null, usageBase: 0, usageRaw: 0, contextRatio: null, tools: 0, toolMs: [], gaps: [], heard: null, backend: 0, backendAt: -Infinity };
/** Samples kept for the medians. */
const KEEP = 30;
/** Backend events closer together than this are one call (the backend streams many events per response). */
const BACKEND_GAP_MS = 1500;
/** A reply gap longer than this is a pause in the conversation, not a reply. */
const MAX_GAP_MS = 60_000;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const keep = (xs: number[], x: number) => [...xs.slice(1 - KEEP), x];

/** The median of `xs` (0 when empty). */
export function median(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** One event in, the next state out. Events before a start are ignored (no conversation to measure). */
export function meterStep(s: MeterState, e: MeterEvent): MeterState {
  if (e.t === "start") return { ...METER_IDLE, startedAt: e.at };
  if (s.startedAt === null) return s;
  switch (e.t) {
    case "in": return { ...s, heard: { at: e.at, ...(finite(e.endMs) ? { endMs: e.endMs } : {}) } };
    case "out": {
      if (!s.heard) return s; // RAG still talking: only its first words after the visitor's count
      // the session's own clock when both ends carry it, else the page's
      const gap = finite(e.startMs) && s.heard.endMs !== undefined && e.startMs >= s.heard.endMs ? e.startMs - s.heard.endMs : e.at - s.heard.at;
      return { ...s, heard: null, gaps: gap >= 0 && gap <= MAX_GAP_MS ? keep(s.gaps, gap) : s.gaps };
    }
    case "tool": return { ...s, tools: s.tools + 1, toolMs: finite(e.ms) && e.ms >= 0 ? keep(s.toolMs, e.ms) : s.toolMs };
    case "backend": return e.at - s.backendAt < BACKEND_GAP_MS ? { ...s, backendAt: e.at } : { ...s, backend: s.backend + 1, backendAt: e.at };
    case "usage": {
      const ratio = finite(e.ratio) && e.ratio >= 0 ? { contextRatio: e.ratio } : {};
      if (!finite(e.seconds) || e.seconds < 0) return { ...s, ...ratio };
      // a count that went backwards is a new session (a voice swap): what the last one billed carries over
      const base = e.seconds < s.usageRaw ? s.usageBase + s.usageRaw : s.usageBase;
      return { ...s, ...ratio, usageBase: base, usageRaw: e.seconds, usageSeconds: base + e.seconds };
    }
  }
}

/** The numbers at `now` (ms since the epoch, the clock "start" used). */
export function meterRead(s: MeterState, now: number): Meter {
  const wall = s.startedAt === null ? 0 : Math.max(0, (now - s.startedAt) / 1000);
  return {
    seconds: Math.round(s.usageSeconds ?? wall),
    toolCalls: s.tools,
    replyGapMs: Math.round(median(s.gaps)),
    toolMsP50: Math.round(median(s.toolMs)),
    contextRatio: s.contextRatio ?? 0,
    backendCalls: s.backend,
  };
}

// the page's one meter (one voice conversation at a time)
let state: MeterState = METER_IDLE;
/** Feeds one event to the page's meter. */
export const feedMeter = (e: MeterEvent): void => { state = meterStep(state, e); };
/** The page's meter right now. */
export const meterNow = (now = Date.now()): Meter => meterRead(state, now);

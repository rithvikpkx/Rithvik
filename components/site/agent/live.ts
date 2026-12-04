import { useSyncExternalStore } from "react";
import { adminHeaders } from "@/lib/admin-tab";
import { QUIET_MAX_MS, QUIET_MS, liveChange, settleMs, tuneOf, type LiveTune } from "@/lib/voice-live";
import { WAKING_MS, keepSample, standby, standbyStep, type Standby, type StandbyEvent, type WakeSample } from "@/lib/voice-standby";
import { MAX_APPEND, sayContent, spokenDone, type SaySample, type SpokenResult } from "@/lib/voice-say";
import { IDLE_TICK_MS, idleTick } from "@/lib/voice-idle";
import { openWindows, type PageContext } from "@/lib/agent/context";
import { feedMeter } from "@/lib/agent/session-meter";
import { SAY_MARK, SITE_ACTION } from "@/lib/voice-eleven";
import { isEleven } from "@/lib/voice";
import { SILENT, bandsOf, lag, lagLine, readBands, type Bands } from "@/lib/voice-audio";
import type { Conversation } from "@elevenlabs/client";

/** Voice mode: one live voice session over WebRTC (mic up, voice down, events on the "oai-events" data channel), as a
 *  module-level store like ./speech. /api/voice/live trades the browser's offer for OpenAI's answer, so the key never
 *  reaches the page. Transcripts go to the handler the agent registers; levels feed the orb. Sessions are billed by
 *  the minute, so one ends itself after MAX_MS, or after a quiet stretch on both sides (lib/voice-idle). Settings can
 *  change mid-session (tuneLive): style and speed as an appended instruction, the voice by a quick reconnect that keeps
 *  the mic, the player and the time budget (lib/voice-live decides which). Between turns the server parks a session in standby
 *  (cheaper; /api/voice/live sets the idle timeout) and speech wakes it: `standby` in the snapshot says so.
 *
 *  Mid-session events, the base the narrated features build on: think(topic, text) feeds the session background facts
 *  (session.thinking.append, coalesced per topic), comment(text) an optional aside (session.commentary.append), and
 *  say(text) a line to speak (session.instructions.append with <say>…</say>). Each kind has a per-conversation budget
 *  that a voice swap carries over. onLive(fn) is a listener bus for what the session does (transcript deltas in and
 *  out, append acks, standby, start and end).
 *
 *  Two providers behind the same exports, chosen per start by the picked voice (an ElevenLabs pick asks /api/voice/live
 *  first, which answers "openai" where ElevenLabs is off; an OpenAI pick goes straight to GPT-Live). The above is GPT-Live. On
 *  ElevenLabs the session is an @elevenlabs/client conversation (WebRTC via LiveKit, loaded only then) whose custom LLM
 *  is /api/voice/llm: transcripts come from its messages, levels from its volume meters, tools from its one client tool
 *  (site_action, which names the real tool), think()/comment() become contextual updates and say() a marked user message
 *  the LLM route speaks verbatim. It has no standby, and its speed is fixed per conversation, so a style or speed change
 *  reconnects like a voice change. */

export type Phase = "off" | "connecting" | "switching" | "ready" | "listening" | "thinking" | "speaking" | "resting" | "error";
/** `standby`: "resting" while GPT-Live is paused, "waking" for a moment after it resumes; unset otherwise. */
/** `warning`: voice mode is about to end by itself ("idle": nobody has spoken for a while; "time": the 10-minute cap
 *  is near), so the stage can say so before it happens. */
export type LiveSnap = { phase: Phase; message: string; muted?: boolean; standby?: "resting" | "waking"; warning?: "idle" | "time" };
export type LiveHandlers = {
  /** One transcript delta. Full duplex, so the two speakers' deltas can interleave; there is no end-of-turn event. */
  transcript: (who: "user" | "agent", delta: string) => void;
  /** Voice mode ended: close the open rows and log what is left. Called once by stopLive (and before a voice swap). */
  turnEnd: () => void;
  /** Runs one tool call on the page (validated by the server first) and resolves to the result text for the model. */
  tool: (name: string, args: string) => Promise<string>;
  /** The conversation so far as plain text, so a new session (or one resumed after a page load) continues it. */
  history?: () => string;
  /** Called once a start attempt settles, so the status bar can show the voice window. */
  refreshUsage?: () => void;
  /** What the visitor is looking at (no selection), read at each start so a voice swap's new session has it too; the
   *  page feed keeps the session current after that. */
  context?: () => PageContext;
  /** Voice mode ended by itself (quiet, the time cap, the service or the connection): `message` says why and how to
   *  pick it back up, for a lasting row in the chat. Not called when the visitor ended it. */
  ended?: (message: string) => void;
};
/** `history` defaults to h.history(), read just before the request; `swap` marks a reconnect for a new voice. */
export type LivePrefs = { voice: string; style: string; rate: number; history?: string; swap?: boolean; wake?: boolean };
/** sessionStorage flag: voice mode was on when the page navigated (recruiter mode), so the next page resumes it. */
export const RESUME_KEY = "rithvik-live-resume";

const MAX_MS = 10 * 60_000;
/** How long before the time cap the stage warns (the quiet-stretch warning's timing is lib/voice-idle's). */
const WARN_TIME_MS = 60_000;
/** RAG's output level above which it counts as speaking (the orb's phase and the quiet-stretch clock agree on it). */
const SPEAKING = 0.04;
/** Why voice mode ended by itself, each with how to pick it back up (the next start carries the conversation over). */
const ENDED = {
  idle: "Voice mode ended after 2 quiet minutes. Tap the mic to pick up where you left off.",
  time: "Voice mode reached its 10-minute limit. Tap the mic to start again; it picks up where you left off.",
  closed: "The voice service ended the conversation. Tap the mic to pick it back up.",
  dropped: "Voice mode lost its connection. Tap the mic to pick up where you left off.",
} as const;
/** How long a "disconnected" connection gets to recover before the session ends. */
const RECOVER_MS = 5000;
const OFF: LiveSnap = { phase: "off", message: "" };
/** The three mid-session append kinds (session.<kind>.append), and how many of each one voice conversation may send. */
export type AppendKind = "thinking" | "commentary" | "instructions";
const APPEND_BUDGET: Record<AppendKind, number> = { thinking: 60, commentary: 6, instructions: 40 };
const THINK_QUIET_MS = 1500; // a topic's newest text goes out after this much quiet...
const THINK_EVERY_MS = 4000; // ...and at most once per topic in this long
const SWAP_WAIT_MS = 8000; // say() waits this long at most for a voice swap's new session
/** The server parks a session after idle_timeout_s with no transcript either way, and only speech wakes it, so a tool
 *  or backend step longer than that would leave its answer waiting until the visitor talks. While work is pending, a
 *  short holding line goes out this long before the cutoff (its transcript restarts the server's clock)... */
const HOLD_LEAD_MS = 6000;
const MAX_HOLDS = 3; // ...at most this many per request
const HOLDS = ["One sec, still on it.", "Still working on that.", "Almost there."];
const IDLE_S_DEFAULT = 15; // lib/voice-standby IDLE_S, until the server says otherwise
const subs = new Set<() => void>();
let snap: LiveSnap = OFF;
/** What outlives a voice swap: the mic, the player and its analysers, and when the session budget runs out. */
type Media = {
  mic: MediaStream; audio: HTMLAudioElement; ac: AudioContext; inA: AnalyserNode; outA: AnalyserNode; out?: AudioNode; until: number;
  /** Appends sent so far, per kind: like `until`, the budget carries over a voice swap. */
  used: Record<AppendKind, number>;
  /** The server-minted live id that keys this conversation's tool budgets; a swap sends it back to keep them. */
  lid?: string;
};
type Session = {
  /** GPT-Live's connection and event channel, or the ElevenLabs conversation: exactly one of the two. */
  m: Media; pc?: RTCPeerConnection; dc?: RTCDataChannel; el?: Conversation; timers: ReturnType<typeof setTimeout>[];
  /** The quiet-stretch clock: when the current stretch began (performance.now()) and the sampler that checks it. */
  quietAt: number; idle: ReturnType<typeof setInterval>;
  thinking: boolean; h: LiveHandlers; tune: LiveTune;
  /** Standby per session: a swapped-in session starts over, since the new GPT-Live session also rests until speech. */
  sb: Standby;
  /** Pending work, so a slow request never strands its answer in standby: when the last transcript arrived (the
   *  server's idle clock), tool calls running here, a tool result sent and not yet spoken about, the delegated backend
   *  mid-response, holding lines said for this request, and the visitor's latest words (for a reconnect's pick-up). */
  work: { txAt: number; tools: number; owed: string | null; backend: boolean; holds: number; ask: string; heard: boolean; rewoke: boolean; holdMs: number };
};
let s: Session | null = null;
let spare: Media | null = null; // a swapped-out session's media, waiting for its replacement
let gen = 0; // a stop() during connecting makes the late connect bail
let want: LiveTune | null = null; // the visitor's latest picks while live
let tuneT: ReturnType<typeof setTimeout> | undefined;
let tuneGen = 0; // a newer change (or a stop) makes a pending one bail
let wakes: WakeSample[] = []; // last few wake latencies, across sessions
let elSpeaking = false, elVad = 0; // the ElevenLabs conversation's mode and latest voice-activity score
let appendSeq = 0; // event ids for appends
/** One think() topic: the text waiting to go out, the last text sent and when, and the pending timer. */
type Topic = { text?: string; sent?: string; at: number; timer?: ReturnType<typeof setTimeout>; evenResting?: boolean };
let topics = new Map<string, Topic>(); // per session: a new (or swapped-in) session has heard none of them

/** What the session did, for features that follow it (tours, co-pilot, the page feed). `in` / `out` are transcript
 *  deltas (with start_ms / end_ms when the event carries them); `appended` is GPT-Live's ack that an append arrived (not
 *  that it was spoken); `ready` fires when a session is live (`swap` for a voice swap's replacement), `ended` once
 *  voice mode stops. */
export type LiveEvent =
  | { t: "in"; text: string; startMs?: number; endMs?: number }
  | { t: "out"; text: string; startMs?: number; endMs?: number }
  | { t: "appended"; kind: AppendKind; id?: string }
  | { t: "paused" } | { t: "resumed" }
  | { t: "ready"; swap: boolean } | { t: "ended" };
const listeners = new Set<(e: LiveEvent) => void>();

/** Subscribes to the session's events and returns the unsubscribe. Listeners run inside the event handler: keep them cheap. */
export function onLive(fn: (e: LiveEvent) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
// X-ray's meter (lib/agent/session-meter) follows the conversation: a new one starts it (a voice swap keeps it), and the
// transcript's timing gives the reply gap
onLive((e) => {
  if (e.t === "ready" && !e.swap) feedMeter({ t: "start", at: Date.now() });
  else if (e.t === "in") feedMeter({ t: "in", at: Date.now(), endMs: e.endMs });
  else if (e.t === "out") feedMeter({ t: "out", at: Date.now(), startMs: e.startMs });
});

/** Hands one event to every listener; a listener that throws can't break the session or the others. */
function emit(e: LiveEvent) {
  for (const f of listeners) { try { f(e); } catch (err) { console.error("[live] listener failed", err); } }
}

const set = (next: Partial<LiveSnap>) => { snap = { ...snap, ...next }; subs.forEach((f) => f()); };
const FFT = 2048; // the analysers' window: fine frequency bins for the blob (the ElevenLabs SDK's size, so both read alike)
const TAIL = 256; // the level reads the newest TAIL samples, the window SPEAKING was tuned on
const buf = new Uint8Array(FFT);
/** RMS level (0..1, boosted) of one analyser's newest TAIL samples. */
function rms(a: AnalyserNode): number {
  a.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = FFT - TAIL; i < FFT; i++) sum += ((buf[i] - 128) / 128) ** 2;
  return Math.min(1, Math.sqrt(sum / TAIL) * 4);
}

/** The live levels for the orb: the visitor's mic and the voice, plus the phase they imply. Cheap; call per frame. */
export function liveLevels(): { mic: number; out: number } {
  // ElevenLabs: its meters are dB-scaled means where room noise alone reads high, so the agent's own speaking/listening
  // mode gates the output level and its voice-activity score stands in for the mic (both 0..1)
  if (s?.el) return { mic: elVad, out: elSpeaking ? Math.max(SPEAKING + 0.01, s.el.getOutputVolume()) : 0 };
  return s ? { mic: rms(s.m.inA), out: rms(s.m.outA) } : { mic: 0, out: 0 };
}

const EL_HZ: [number, number] = [100, 8000]; // the ElevenLabs SDK resamples its spectra to the voice range
const ragLag = lagLine();
/** The audio itself, for the blob: RAG's output and the visitor's mic as loudness and speech bands (lib/voice-audio).
 *  GPT-Live: our analysers on the playing stream and the mic, RAG's read `outputLatency` late so the blob moves with
 *  what is heard. ElevenLabs: the SDK's own analysers on its playing track and its mic (spectra only; it plays through
 *  its own element and AudioContext, so there is nothing else to tap). Silence outside a session. Call per frame. */
export function liveAudio(): { rag: Bands; you: Bands } {
  if (s?.el) return { rag: bandsOf(s.el.getOutputByteFrequencyData(), ...EL_HZ), you: bandsOf(s.el.getInputByteFrequencyData(), ...EL_HZ) };
  if (!s) { ragLag.at.length = ragLag.b.length = 0; return { rag: SILENT, you: SILENT }; } // the next session starts clean
  const ac = s.m.ac, late = (ac.outputLatency || 0) + (ac.baseLatency || 0); // outputLatency is missing in some Safaris
  return { rag: lag(ragLag, performance.now() / 1000, readBands(s.m.outA), Math.min(0.3, late)), you: readBands(s.m.inA) };
}

/** Restarts the quiet-stretch clock. Transcripts call it (and a narration finishing), never standby's pause/resume or
 *  the mic level: speech-like noise can wake the session without anyone saying a word, and letting that keep it alive
 *  would let a noisy room hold it open (and billed) forever. RAG being audible holds the clock too (idleCheck). */
function touch() {
  if (!s) return;
  s.quietAt = performance.now();
  if (snap.warning === "idle") set({ warning: undefined });
}

let narrating = 0; // narrations acting or speaking a line right now (./narrate): their gaps aren't a quiet stretch
/** A narration's hold on the quiet-stretch clock: call it with true while the narration acts or speaks, false once it
 *  pauses or ends (which restarts the clock, as RAG falling silent does). One handle per narration; repeats are no-ops. */
export function liveHold(): (on: boolean) => void {
  let held = false;
  return (on) => {
    if (on === held) return;
    held = on;
    narrating += on ? 1 : -1;
    if (!on) touch();
  };
}

/** Samples the quiet-stretch clock (lib/voice-idle): RAG audible or a narration running holds it; the warning comes and
 *  goes with it (never over the time cap's), and a stretch that runs out ends voice mode. */
function idleCheck() {
  if (!s) return;
  holdCheck(s, performance.now());
  const { quietSince, verdict } = idleTick(s.quietAt, performance.now(), narrating > 0 || liveLevels().out > SPEAKING);
  s.quietAt = quietSince;
  if (verdict === "end") { stopLive(ENDED.idle); return; }
  const warning = verdict === "warn" ? "idle" : undefined;
  if (snap.warning !== "time" && snap.warning !== warning) set({ warning });
}
/** The stage's "Keep going" on the quiet-stretch warning: restarts the countdown as if someone had spoken. Bounded by
 *  the 10-minute cap, so a tab left open can't keep a billed session alive for long. */
export function keepLive() { touch(); }

/** Feeds one standby event to the session's reducer: mirrors resting/waking into the snapshot and logs a wake's
 *  latency once its first reply arrives. */
function onStandby(e: StandbyEvent) {
  if (!s) return;
  const prev = s.sb.rest;
  const { s: next, sample } = standbyStep(s.sb, e, performance.now());
  s.sb = next;
  if (sample) {
    wakes = keepSample(wakes, sample);
    console.debug(`[live] wake latency ${Math.round(sample.ms)} ms`, { replyAfterLastWordsMs: sample.gapMs === null ? null : Math.round(sample.gapMs), firstWake: sample.first });
  }
  if (next.rest === prev) return;
  if (next.rest === "resting") s.thinking = false; // nothing is pending once the server parks the session
  if (next.rest === "waking") s.timers.push(setTimeout(() => onStandby("settled"), WAKING_MS));
  const shown = next.rest === "resting" || next.rest === "waking" ? next.rest : undefined;
  if (shown !== snap.standby) set({ standby: shown }); // starting -> awake changes nothing on screen: no re-render
}

/** The last few wake latencies (newest last), for a later dashboard. `ms` runs from the wake to RAG's first output, so
 *  it includes the visitor's own words; `gapMs` runs from their last transcribed words to that output. */
export const wakeLatencies = (): readonly WakeSample[] => wakes;

/** The last few words RAG said (its output transcript, newest last): a small ring the living site reads its mood
 *  from (./pulse). It is only ever read on this page; nothing is stored or sent. */
const SAID_MAX = 160;
let said = "";
export const liveSaid = (): string => said;

type Item = { type?: string; call_id?: string; name?: string; arguments?: string };
type Inner = { type?: string; item?: Item };
const answered = new Set<string>(); // a call can surface in more than one event shape; answer it once

/** Runs one tool call on the page (h.tool validates it on the server first) and resolves to the result for the model. */
async function runTool(h: LiveHandlers, name: string, args: string): Promise<string> {
  const mine = s;
  if (mine) { mine.thinking = true; mine.work.tools++; }
  let output: string;
  const t0 = performance.now();
  try { output = await h.tool(name, args); } catch { output = "Rejected: the action failed."; }
  feedMeter({ t: "tool", ms: performance.now() - t0 });
  if (mine) mine.work.tools--;
  return output;
}

/** Runs a tool call from GPT-Live's backend and hands the result back so the voice can carry on. */
async function onCall(h: LiveHandlers, it: Item) {
  if (!it.call_id || !it.name || answered.has(it.call_id)) return;
  answered.add(it.call_id);
  const mine = s;
  const output = await runTool(h, it.name, it.arguments ?? "{}");
  const done = `${it.name} returned: ${output.slice(0, 300)}`;
  const dc = s === mine ? s?.dc : undefined; // a voice swap since: the call belonged to the old session
  if (!mine || !dc || dc.readyState !== "open") return;
  // parked while the tool ran: a result sent now would wait for the visitor's next words, so pick it up in a fresh session
  if (mine.sb.rest === "resting" && !mine.work.rewoke && snap.phase !== "switching") { void rewake(done); return; }
  mine.work.owed = done;
  dc.send(JSON.stringify({ type: "response.item.create", item: { type: "function_call_output", call_id: it.call_id, output } }));
  dc.send(JSON.stringify({ type: "response.create" }));
}

/** True while the visitor is owed an answer: a tool running, a result not yet spoken about, or the backend working. */
const pending = (x: Session) => x.work.tools > 0 || x.work.owed !== null || x.work.backend;

/** The pending-work side of the idle tick: close to the server's standby cutoff with work still pending, RAG says a
 *  short holding line (an output transcript restarts that clock), at most MAX_HOLDS per request. */
function holdCheck(x: Session, now: number) {
  const w = x.work;
  if (!pending(x) || x.sb.rest === "resting" || w.holds >= MAX_HOLDS || now - w.txAt < w.holdMs || liveLevels().out > SPEAKING) return;
  if (append("instructions", `<say>${HOLDS[w.holds % HOLDS.length]}</say>`, "hold")) w.holds++;
  w.txAt = now; // one try per window, sent or not
}

/** The session was parked (or a tool finished while it was) with an answer still owed, and only speech wakes a parked
 *  session: reconnect at once (a voice swap's path, keeping the voice, the mic and the budget, with no wake-on-speech
 *  so it starts listening and talking straight away) and have RAG pick the request back up. Once per request. */
async function rewake(done?: string) {
  const x = s;
  if (!x || x.work.rewoke || snap.phase === "switching") return;
  x.work.rewoke = true;
  const ask = x.work.ask.trim(), note = done ?? x.work.owed;
  set({ phase: "switching", message: "", standby: undefined, warning: undefined });
  close(true);
  x.h.turnEnd();
  await startLive(x.h, { voice: x.tune.voice, style: x.tune.style, rate: x.tune.rate, swap: true, wake: true });
  const cur = s;
  if (!cur || cur.m !== x.m) return; // the reconnect failed or voice mode ended meanwhile
  cur.work.rewoke = true; // never chain reconnects for the same request
  cur.work.ask = x.work.ask;
  // the answer is in, but the data channel may still be opening: an append before then would be dropped
  const cdc = cur.dc;
  if (cdc && cdc.readyState !== "open") await new Promise<void>((r) => { cdc.addEventListener("open", () => r(), { once: true }); setTimeout(r, 5000); });
  if (s !== cur) return;
  append("instructions", `The connection paused while you were working on the visitor's last request${ask ? ` ("${sayContent(ask).slice(0, 300)}")` : ""}${note ? `; ${sayContent(note)}` : ""}. Don't greet them or mention reconnecting: carry on now, without waiting for them to speak, and give them the answer (look it up again if you need to).`, "rewake");
}

type Ms = { startMs?: number; endMs?: number };
/** The visitor's words (a delta on GPT-Live, a whole message on ElevenLabs). */
function heardIn(h: LiveHandlers, text: string, ms: Ms = {}) {
  if (s) s.thinking = true; // the deltas carry no turn boundaries; the agent's transcript groups them (lib/voice-turns)
  if (s && text) {
    const w = s.work;
    if (!w.heard) { w.ask = ""; w.holds = 0; w.rewoke = false; } // a new request: its own holds and pick-up
    w.heard = true; w.ask = (w.ask + text).slice(-300); w.txAt = performance.now();
  }
  if (text) h.transcript("user", text);
  if (text) onStandby("input");
  touch();
  if (text) { emit({ t: "in", text, ...ms }); flushHeld(); } // the visitor's words end a rest: held thinking goes out
}
/** RAG's words. */
function heardOut(h: LiveHandlers, text: string, ms: Ms = {}) {
  if (s) s.thinking = false;
  if (s && text) { s.work.heard = false; s.work.txAt = performance.now(); } // a holding line too: the work stays pending
  if (text) h.transcript("agent", text);
  if (text) said = (said + text).slice(-SAID_MAX);
  if (text) onStandby("output");
  touch();
  if (text) emit({ t: "out", text, ...ms });
}

/** One event from the data channel. Payload fields are read defensively. */
function onEvent(h: LiveHandlers, raw: string) {
  let e: { type?: string; delta?: string; text?: string; transcript?: string; event?: Inner; response_event?: Inner; data?: Inner; item?: Item; error?: { message?: string }; event_id?: string; start_ms?: number; end_ms?: number };
  try { e = JSON.parse(raw); } catch { return; }
  const text = e.delta ?? e.text ?? e.transcript ?? "";
  const ms = { ...(typeof e.start_ms === "number" ? { startMs: e.start_ms } : {}), ...(typeof e.end_ms === "number" ? { endMs: e.end_ms } : {}) };
  switch (e.type) {
    case "session.started": set({ phase: "ready", message: "" }); touch(); break;
    case "session.input_transcript.delta": heardIn(h, text, ms); break;
    case "session.output_transcript.delta": heardOut(h, text, ms); break;
    case "response.event": { // the backend at work; a finished function call is ours to run
      if (s) s.thinking = true;
      feedMeter({ t: "backend", at: Date.now() });
      const inner = e.event ?? e.response_event ?? e.data;
      if (s && inner?.type) { // the backend's lifecycle: a sent tool result is taken up once it starts a response
        s.work.backend = !/^response\.(completed|done|failed|incomplete|cancelled)$/.test(inner.type);
        if (inner.type === "response.created") s.work.owed = null;
      }
      if (inner?.type === "response.output_item.done" && inner.item?.type === "function_call") void onCall(h, inner.item);
      break;
    }
    case "response.output_item.done": if (e.item?.type === "function_call") void onCall(h, e.item); break;
    // standby (no payload beyond `type` is documented): the idle timeout paused inference / speech resumed it
    case "session.paused":
      onStandby("paused"); emit({ t: "paused" });
      // parked with an answer owed: a running tool's result picks it up itself (onCall), anything else does here
      if (s && pending(s) && s.work.tools === 0) void rewake();
      break;
    case "session.resumed": onStandby("resumed"); emit({ t: "resumed" }); flushHeld(); break;
    // delivered, not played: the session has the append, whenever it gets to it
    case "session.thinking.appended": emit({ t: "appended", kind: "thinking", id: e.event_id }); break;
    case "session.commentary.appended": emit({ t: "appended", kind: "commentary", id: e.event_id }); break;
    case "session.instructions.appended": emit({ t: "appended", kind: "instructions", id: e.event_id }); break;
    case "session.usage.updated": { // its payload isn't documented: read the likely fields, else X-ray keeps its own clock
      const u = (e as { usage?: Record<string, unknown> }).usage ?? (e as Record<string, unknown>);
      feedMeter({ t: "usage", seconds: (u.seconds ?? u.duration_seconds ?? u.audio_seconds) as number | undefined, ratio: (u.context_ratio ?? u.context_window_ratio) as number | undefined });
      break;
    }
    case "session.closed": stopLive(ENDED.closed); break; // the service ended it: say so, never a silent stop
    case "error": case "session.error": console.warn("[live]", e.error?.message ?? raw.slice(0, 200)); break;
  }
}

/** The phase right now, from levels and events: talking wins, then the voice, then a pending answer; while parked in
 *  standby it is "resting" (never "thinking" or "ready"). Connecting and switching win over all of it, so a voice swap
 *  never flashes "resting". The first audible output after a wake ends that wake's latency clock here, since audio can
 *  start before its transcript does. */
export function livePhase(): Phase {
  if (!s || snap.phase === "connecting" || snap.phase === "switching" || snap.phase === "off" || snap.phase === "error") return snap.phase;
  const { mic, out } = liveLevels();
  if (out > SPEAKING && s.sb.wokeAt !== null) onStandby("output");
  return out > SPEAKING ? "speaking" : mic > 0.12 ? "listening" : s.sb.rest === "resting" ? "resting" : s.thinking ? "thinking" : "ready";
}

/** Opens the mic and the player (with analysers for the orb); `until` starts the session's time budget. If any step
 *  after the mic fails, it stops the mic and closes the AudioContext it made before rethrowing, so nothing leaks. */
async function openMedia(): Promise<Media> {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  let ac: AudioContext | undefined;
  try {
    const audio = new Audio();
    audio.autoplay = true;
    ac = new AudioContext();
    void ac.resume();
    const inA = ac.createAnalyser(), outA = ac.createAnalyser();
    inA.fftSize = outA.fftSize = FFT;
    inA.smoothingTimeConstant = outA.smoothingTimeConstant = 0.5; // spectra for the blob: follow syllables, not every frame's jitter
    ac.createMediaStreamSource(mic).connect(inA);
    return { mic, audio, ac, inA, outA, until: Date.now() + MAX_MS, used: { thinking: 0, commentary: 0, instructions: 0 } };
  } catch (err) {
    mic.getTracks().forEach((t) => t.stop());
    void ac?.close().catch(() => {});
    throw err;
  }
}

/** Releases the mic and the player. */
function release(m: Media) {
  m.mic.getTracks().forEach((t) => t.stop());
  m.audio.srcObject = null;
  void m.ac.close().catch(() => {});
}

/** Starts a voice session (call from a click: it asks for the mic). Resolves once connected or failed. A swap's
 *  replacement reuses the spare media, so it needs no new permission or gesture and keeps the "switching" phase. */
export async function startLive(h: LiveHandlers, prefs: LivePrefs) {
  if (s || snap.phase === "connecting") return;
  const mine = ++gen;
  let m = spare;
  const swapping = !!m; // a voice swap's replacement: voice mode is already on
  spare = null;
  if (!m) set({ phase: "connecting", message: "Connecting…" });
  let pc: RTCPeerConnection | undefined;
  let el: Conversation | undefined;
  try {
    const md = m ?? (m = await openMedia());
    /** The request body, read late so a swap's just-flushed turn is in the history. */
    const body = () => {
      const history = prefs.history ?? h.history?.();
      const page = h.context?.();
      const context = page ? { ...page, selection: undefined, windows: openWindows() } : undefined; // the server allow-lists it again
      return { ...prefs, history, context, lid: md.lid };
    };
    type Answer = { provider?: string; sdp?: string; error?: string; lid?: unknown; idleS?: unknown; token?: string; ctx?: string; voiceId?: string; tool?: string; maxS?: number; tts?: { speed?: number; stability?: number; similarityBoost?: number } };
    const ask = async (extra: Record<string, unknown>): Promise<Answer> => {
      const res = await fetch("/api/voice/live", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify({ ...body(), ...extra }) });
      const data = (await res.json().catch(() => ({}))) as Answer;
      if (!res.ok) throw new Error(data.error ?? "Voice mode could not start.");
      if (mine !== gen) throw new Error("");
      if (typeof data.lid === "string") md.lid = data.lid;
      return data;
    };
    let data: Answer = {};
    // an ElevenLabs pick starts from this answer (no offer); it says "openai" where ElevenLabs is off (a free probe)
    if (isEleven(prefs.voice)) data = await ask({});
    if (data.provider === "elevenlabs") {
      if (!data.token) throw new Error("Voice mode could not start.");
      el = await startEleven(h, data, mine);
      md.mic.getTracks().forEach((t) => t.stop()); // the SDK captures its own; ours only asked for permission
    } else {
      pc = new RTCPeerConnection();
      const conn = pc;
      pc.ontrack = (ev) => {
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        md.audio.srcObject = stream;
        // after a page load (resumed session) the browser may block sound until a tap: say so, and the orb unmutes
        md.audio.play().catch(() => set({ muted: true }));
        md.out?.disconnect(); // a swapped-out session's voice
        md.out = md.ac.createMediaStreamSource(stream);
        md.out.connect(md.outA); // listen only; playback stays on the <audio> element
      };
      md.mic.getAudioTracks().forEach((t) => conn.addTrack(t, md.mic));
      const dc = conn.createDataChannel("oai-events");
      await conn.setLocalDescription(await conn.createOffer());
      // the endpoint wants the full offer, so wait for ICE gathering (bounded)
      await new Promise<void>((done) => {
        if (conn.iceGatheringState === "complete") return done();
        const t = setTimeout(done, 4000);
        conn.addEventListener("icegatheringstatechange", () => { if (conn.iceGatheringState === "complete") { clearTimeout(t); done(); } });
      });
      data = await ask({ sdp: conn.localDescription?.sdp });
      if (!data.sdp) throw new Error(data.error ?? "Voice mode could not start.");
      await conn.setRemoteDescription({ type: "answer", sdp: data.sdp });
      dc.onmessage = (e) => onEvent(h, String(e.data));
      el = undefined;
      return live(h, prefs, md, { pc: conn, dc }, typeof data.idleS === "number" ? data.idleS : IDLE_S_DEFAULT);
    }
    live(h, prefs, md, { el }, Infinity);
  } catch (err) {
    // a fresh start's media (openMedia cleans up after itself if it fails partway) or a swap's spare: either way the
    // mic stops and the AudioContext closes, so a failed or refused start never leaks one
    if (m) release(m);
    pc?.close();
    void el?.endSession().catch(() => {});
    if (mine !== gen) return;
    const denied = (err as Error).name === "NotAllowedError";
    set({ phase: "error", message: denied ? "Microphone blocked. Allow it in your browser." : (err as Error).message || "Voice mode could not start.", standby: undefined });
    // the swap's reconnect failed: voice mode is over (its turn already closed), so end it as stopLive would
    if (swapping) { want = null; clearTimeout(tuneT); clearTopics(); emit({ t: "ended" }); }
    setTimeout(() => { if (snap.phase === "error") set(OFF); }, 5000);
  }
}

/** Makes a connected transport the current session: the time budget's timers (a swap's replacement inherits the
 *  budget), the quiet-stretch sampler and, for GPT-Live, the connection watchdog (ElevenLabs reports drops through
 *  onDisconnect); then shows it live. `idleS` is the server's standby cutoff (Infinity: no standby, so no holding lines). */
function live(h: LiveHandlers, prefs: LivePrefs, md: Media, t: { pc?: RTCPeerConnection; dc?: RTCDataChannel; el?: Conversation }, idleS: number) {
  // the budget carries over a swap, so switching voices never buys extra minutes
  const cur: Session = { m: md, ...t, timers: [
    setTimeout(() => stopLive(ENDED.time), Math.max(0, md.until - Date.now())),
    // a minute out: the stage says so, and the voice is told so it can wrap up rather than be cut off mid-answer
    setTimeout(() => { set({ warning: "time" }); think("session", "About one minute is left in this voice conversation. Mention it briefly once, and that they can start voice mode again afterwards."); }, Math.max(0, md.until - Date.now() - WARN_TIME_MS)),
  ], quietAt: performance.now(), idle: setInterval(idleCheck, IDLE_TICK_MS), thinking: false, h, tune: tuneOf(prefs), sb: standby(),
    work: { txAt: performance.now(), tools: 0, owed: null, backend: false, holds: 0, ask: "", heard: false, rewoke: false, holdMs: Math.max(2500, idleS * 1000 - HOLD_LEAD_MS) } };
  s = cur;
  const conn = t.pc;
  if (conn) {
    let drop: ReturnType<typeof setTimeout> | undefined;
    conn.onconnectionstatechange = () => {
      const st = conn.connectionState;
      clearTimeout(drop);
      if (s !== cur) return; // already stopped or swapped out (close() closes the connection itself)
      if (st === "failed" || st === "closed") stopLive(ENDED.dropped);
      // "disconnected" is often a blip WebRTC recovers from on its own: end only if it lasts
      else if (st === "disconnected") drop = setTimeout(() => { if (s === cur && conn.connectionState !== "connected") stopLive(ENDED.dropped); }, RECOVER_MS);
    };
  }
  set({ phase: "ready", message: "", standby: undefined });
  touch();
  clearTopics(); // this session has heard none of the last one's thinking
  emit({ t: "ready", swap: !!prefs.swap });
  schedule(); // picks made while this session was connecting
}

/** Starts an ElevenLabs conversation from /api/voice/live's answer: the token, the picked voice's settings, the signed
 *  visitor context for the custom LLM, and site_action routed to the page's tool runner. The SDK is loaded only here. */
async function startEleven(h: LiveHandlers, d: { token?: string; ctx?: string; voiceId?: string; tool?: string; tts?: { speed?: number; stability?: number; similarityBoost?: number } }, mine: number): Promise<Conversation> {
  const { Conversation } = await import("@elevenlabs/client");
  let conv: Conversation | undefined; // declared first: callbacks can fire inside startSession, before it resolves
  elSpeaking = false; elVad = 0;
  // eslint-disable-next-line prefer-const -- a const here would be in its TDZ for those early callbacks
  conv = await Conversation.startSession({
    conversationToken: d.token!,
    connectionType: "webrtc",
    overrides: { tts: { voiceId: d.voiceId, ...d.tts } },
    customLlmExtraBody: { ctx: d.ctx },
    clientTools: {
      [d.tool ?? SITE_ACTION]: (p: { name?: unknown; args?: unknown }) =>
        runTool(h, String(p?.name ?? ""), typeof p?.args === "string" ? p.args : JSON.stringify(p?.args ?? {})),
    },
    // whole messages, not deltas: the leading space keeps them apart in a row (lib/voice-turns joins deltas as-is)
    onMessage: (m) => {
      const text = m.message?.trim();
      if (!conv || s?.el !== conv || !text) return;
      if (m.source !== "user") heardOut(h, ` ${text}`);
      else if (!text.startsWith(SAY_MARK)) heardIn(h, ` ${text}`); // a say() request is the page's, not the visitor's
    },
    onModeChange: ({ mode }) => { if (conv && s?.el === conv) elSpeaking = mode === "speaking"; },
    onVadScore: ({ vadScore }) => { if (conv && s?.el === conv) elVad = vadScore; },
    onDisconnect: (x) => { if (conv && s?.el === conv && x.reason !== "user") stopLive(x.reason === "agent" ? ENDED.closed : ENDED.dropped); },
    onError: (msg) => console.warn("[live]", msg),
  });
  if (mine !== gen) { void conv.endSession().catch(() => {}); throw new Error(""); }
  return conv;
}

/** Closes the current session's connection and timers; `keep` hands its media to the next session instead of
 *  releasing it. Detaches its handlers first, so the old session's late events can't touch the new one. */
function close(keep: boolean): Session | null {
  const x = s;
  s = null;
  if (!x) return null;
  if (x.dc) x.dc.onmessage = null;
  if (x.pc) { x.pc.onconnectionstatechange = null; x.pc.ontrack = null; }
  try { if (x.dc?.readyState === "open") x.dc.send(JSON.stringify({ type: "session.close" })); } catch { /* closing anyway */ }
  x.timers.forEach(clearTimeout); clearInterval(x.idle);
  if (keep) spare = x.m; else release(x.m);
  void x.el?.endSession().catch(() => {}); // its callbacks check s, which no longer names it
  setTimeout(() => x.pc?.close(), 300); // give session.close a moment to leave
  return x;
}

/** Ends the session and releases the mic, then closes the open transcript rows (however it ended: a click, Esc, the
 *  timers or a dropped connection); `message` explains why when it ended by itself. */
export function stopLive(message = "") {
  gen++; tuneGen++;
  clearTimeout(tuneT);
  want = null;
  const swapping = snap.phase === "switching"; // mid-swap there is no session to close, but voice mode was on
  const x = close(false);
  if (spare) { release(spare); spare = null; } // stopped mid-swap
  clearTopics();
  said = ""; // the words end with the conversation: the next one starts with no mood
  set({ phase: "off", message, muted: false, standby: undefined, warning: undefined });
  x?.h.turnEnd();
  if (message && x) x.h.ended?.(message); // a lasting row in the chat: the status line's few words are easy to miss
  if (x || swapping) emit({ t: "ended" }); // a narration waiting on this conversation must hear it end either way
  if (message) setTimeout(() => { if (snap.phase === "off") set({ message: "" }); }, 12_000);
}

/** Applies the visitor's voice, style and speed picks to the live session: lib/voice-live decides between nothing, an
 *  appended style/pace instruction and a reconnect. Debounced, and held until the agent pauses (bounded), so a change
 *  never cuts a sentence off. Call on every change while live; a no-op otherwise. */
export function tuneLive(p: { voice: string; style: string; rate: number }) {
  if (!liveActive()) return;
  want = tuneOf(p);
  tuneGen++;
  schedule();
}

/** Arms the debounce for the pending picks, if they differ from what the live session already speaks with. */
function schedule() {
  clearTimeout(tuneT);
  if (!s || !want || liveChange(s.tune, want).t === "none") return; // a session still starting calls this once live
  tuneT = setTimeout(() => void applyTune(), settleMs(s.tune, want));
}

/** Waits for a pause in the agent's speech, then appends the new style and pace or swaps the voice. */
async function applyTune() {
  const mine = ++tuneGen;
  await liveQuiet(QUIET_MAX_MS, QUIET_MS);
  if (mine !== tuneGen || !s || !want) return; // a newer change, or the session ended
  const next = want, lc = liveChange(s.tune, next);
  const c = lc.t === "append" && s.el ? { t: "swap" as const } : lc; // ElevenLabs fixes speed and voice per conversation
  if (c.t === "append") {
    if (append("instructions", c.text, "tune")) s.tune = next; // counts against the instructions budget, like say()
  } else if (c.t === "swap") {
    // the voice is fixed at startup: close this session without ending voice mode, then start one with the new voice
    set({ phase: "switching", message: "", standby: undefined, warning: undefined }); // the old session's rest state goes with it
    const x = close(true)!;
    x.h.turnEnd(); // the open turn goes into the history the new session is seeded with
    await startLive(x.h, { voice: next.voice, style: next.style, rate: next.rate, swap: true });
    x.h.refreshUsage?.();
  }
}

/** Sends one session-wide append (delegation_id null: the documented way to steer a live session whose instructions
 *  are fixed), clamped to MAX_APPEND. False when no session is open or this kind's budget is spent (logged). */
function append(kind: AppendKind, content: string, tag: string = kind): boolean {
  if (!s || (!s.el && s.dc?.readyState !== "open")) return false;
  const used = s.m.used;
  if (used[kind] >= APPEND_BUDGET[kind]) { console.debug(`[live] ${kind} budget spent (${APPEND_BUDGET[kind]}), dropped:`, content.slice(0, 80)); return false; }
  used[kind]++;
  if (s.el) { elAppend(s.el, kind, content.slice(0, MAX_APPEND)); return true; }
  s.dc!.send(JSON.stringify({ type: `session.${kind}.append`, event_id: `${tag}_${++appendSeq}`, delegation_id: null, content: content.slice(0, MAX_APPEND) }));
  return true;
}

/** An append on ElevenLabs: a <say> line becomes a marked user message (/api/voice/llm speaks it verbatim), anything
 *  else a contextual update, which the LLM route frames as page context. No server ack exists, so it is acked here. */
function elAppend(el: Conversation, kind: AppendKind, content: string) {
  const line = kind === "instructions" ? /^<say>([\s\S]*)<\/say>$/.exec(content)?.[1] : undefined;
  if (line !== undefined) el.sendUserMessage(`${SAY_MARK} ${line}`);
  else el.sendContextualUpdate(kind === "commentary" ? `Optional aside (commentary): ${content}` : content);
  emit({ t: "appended", kind });
}

/** Background facts for the session (what is on screen, a tour's state) as session.thinking.append. Coalesced per
 *  `topic`: the newest text replaces a pending one and goes out after THINK_QUIET_MS of quiet, at most once per topic
 *  every THINK_EVERY_MS, never twice in a row with the same text. While the session rests it is held until it resumes
 *  or the visitor speaks, so a page update can't wake it at the active rate; `evenResting` sends it anyway, for a
 *  deliberate act (a highlight) whose context must be there before the visitor's reply. A no-op without a session. */
export function think(topic: string, text: string, o: { evenResting?: boolean } = {}) {
  if (!s) return;
  const tp = topics.get(topic) ?? { at: -Infinity };
  tp.evenResting = o.evenResting;
  topics.set(topic, tp);
  clearTimeout(tp.timer);
  tp.timer = undefined;
  tp.text = text === tp.sent ? undefined : text; // back to what the session already has: nothing to send
  if (tp.text === undefined) return;
  tp.timer = setTimeout(() => sendTopic(topic), Math.max(THINK_QUIET_MS, tp.at + THINK_EVERY_MS - performance.now()));
}
/** Sends a topic's pending text, unless the session is resting (then flushHeld sends it later). */
function sendTopic(topic: string) {
  const tp = topics.get(topic);
  if (!tp || tp.text === undefined || !s) return;
  tp.timer = undefined;
  if (s.sb.rest === "resting" && !tp.evenResting) return; // held: the text stays pending for flushHeld
  if (append("thinking", tp.text, `think_${topic}`)) { tp.sent = tp.text; tp.at = performance.now(); }
  tp.text = undefined; // sent, or dropped by the budget
}
/** Sends every topic held while the session rested (it resumed, or the visitor spoke). */
function flushHeld() {
  for (const [k, tp] of topics) if (tp.text !== undefined && tp.timer === undefined) sendTopic(k);
}
/** Forgets every topic and its pending timer: the session ended, or a new one started. */
function clearTopics() {
  topics.forEach((tp) => clearTimeout(tp.timer));
  topics = new Map();
}

/** An optional aside the voice may mention if the moment suits (session.commentary.append; 6 per conversation).
 *  Returns whether it was sent. */
export function comment(text: string): boolean {
  return append("commentary", text);
}

/** Has the voice speak `text` (session.instructions.append with <say>…</say>; 40 per conversation, shared with style
 *  changes). Unless `interrupt`, it first waits for the voice to go quiet (liveQuiet, bounded), so a line never cuts
 *  RAG off mid-sentence; a `signal` aborted during that wait cancels the line. A voice swap during the wait is waited
 *  out (the line goes to the new voice); voice mode ending, or a new conversation starting, drops it. Angle brackets
 *  and control characters are stripped, so page text can't close the tag. Resolves to whether it was sent; follow it
 *  with waitSpoken to learn when the line has been spoken. */
export async function say(text: string, { interrupt = false, signal }: { interrupt?: boolean; signal?: AbortSignal } = {}): Promise<boolean> {
  const line = sayContent(text);
  const conv = s?.m; // the media outlives a voice swap, so it names this conversation
  if (!line || !conv) return false;
  if (!interrupt) await liveQuiet(undefined, undefined, signal);
  for (let t = 0; !s && snap.phase === "switching" && t < SWAP_WAIT_MS && !signal?.aborted; t += 100) await new Promise((r) => setTimeout(r, 100));
  if (signal?.aborted || s?.m !== conv) return false;
  return append("instructions", `<say>${line}</say>`, "say");
}

/** Waits for a line just sent with say() to finish, deciding from the output level with the transcript as a backup
 *  (lib/voice-say spokenDone, sampled every 100 ms): "done" once spoken through, "interrupted" when the visitor talks
 *  over it (or `signal` aborts), "dropped" when it never starts or voice mode ends. `est` is estSpeechMs(line, rate).
 *  Call it right after say() resolves, so only this line's speech counts. */
export function waitSpoken(est: number, signal?: AbortSignal): Promise<SpokenResult> {
  return new Promise((resolve) => {
    const start = performance.now(), samples: SaySample[] = [];
    let delta: SaySample["delta"]; // a transcript delta since the last sample; the visitor's wins
    const off = onLive((e) => {
      if (e.t === "in" && e.text.trim()) delta = "in";
      else if (e.t === "out" && e.text && delta !== "in") delta = "out";
    });
    const finish = (r: SpokenResult) => { clearInterval(iv); off(); signal?.removeEventListener("abort", abort); resolve(r); };
    const abort = () => finish("interrupted");
    const iv = setInterval(() => {
      if (!s) return finish("dropped"); // voice mode ended or is swapping: this line is gone
      const now = performance.now(), { mic, out } = liveLevels();
      samples.push({ at: now, out, mic, ...(delta ? { delta } : {}) });
      delta = undefined;
      const r = spokenDone(samples, now, est, start);
      if (r) finish(r);
    }, 100);
    if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
  });
}

/** This voice conversation's live id (sent with each tool call so /api/voice/tool can count its budgets), or null
 *  outside voice mode. It survives a voice swap. */
export const liveId = (): string | null => s?.m.lid ?? null;

/** True while a session is connecting, live or swapping voices. */
export const liveActive = () => !!s || snap.phase === "connecting" || snap.phase === "switching";

/** Resolves once the voice has been quiet for `need` ms (or after `max` ms, or as soon as `signal` aborts), e.g. before
 *  navigating away mid-answer. */
export async function liveQuiet(max = 8000, need = 700, signal?: AbortSignal) {
  let quiet = 0;
  for (let t = 0; t < max && quiet < need && !signal?.aborted; t += 100) { await new Promise((r) => setTimeout(r, 100)); quiet = livePhase() === "speaking" ? 0 : quiet + 100; }
}

/** Starts sound the browser held back (autoplay after a page load); call from a tap. */
export function unmuteLive() {
  if (!s) return;
  void s.m.audio.play().catch(() => {});
  void s.m.ac.resume().catch(() => {});
  set({ muted: false });
}

/** Voice-mode state for the UI. */
export function useLive(): LiveSnap {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => OFF);
}

import { useSyncExternalStore } from "react";
import { adminHeaders } from "@/lib/admin-tab";
import { QUIET_MAX_MS, QUIET_MS, liveChange, settleMs, tuneOf, type LiveTune } from "@/lib/voice-live";
import { WAKING_MS, keepSample, standby, standbyStep, type Standby, type StandbyEvent, type WakeSample } from "@/lib/voice-standby";

/** Voice mode: one live voice session over WebRTC (mic up, voice down, events on the "oai-events" data channel), as a
 *  module-level store like ./speech. /api/voice/live trades the browser's offer for OpenAI's answer, so the key never
 *  reaches the page. Transcripts go to the handler the agent registers; levels feed the orb. Sessions are billed by
 *  the minute, so one ends itself after MAX_MS, or IDLE_MS with nobody talking. Settings can change mid-session
 *  (tuneLive): style and speed as an appended instruction, the voice by a quick reconnect that keeps the mic, the
 *  player and the time budget (lib/voice-live decides which). Between turns the server parks a session in standby
 *  (cheaper; /api/voice/live sets the idle timeout) and speech wakes it: `standby` in the snapshot says so. */

export type Phase = "off" | "connecting" | "switching" | "ready" | "listening" | "thinking" | "speaking" | "resting" | "error";
/** `standby`: "resting" while GPT-Live is paused, "waking" for a moment after it resumes; unset otherwise. */
export type LiveSnap = { phase: Phase; message: string; muted?: boolean; standby?: "resting" | "waking" };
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
};
/** `history` defaults to h.history(), read just before the request; `swap` marks a reconnect for a new voice. */
export type LivePrefs = { voice: string; style: string; rate: number; history?: string; swap?: boolean };
/** sessionStorage flag: voice mode was on when the page navigated (recruiter mode), so the next page resumes it. */
export const RESUME_KEY = "rithvik-live-resume";

const MAX_MS = 10 * 60_000;
const IDLE_MS = 2 * 60_000;
/** How long a "disconnected" connection gets to recover before the session ends. */
const RECOVER_MS = 5000;
const OFF: LiveSnap = { phase: "off", message: "" };
const subs = new Set<() => void>();
let snap: LiveSnap = OFF;
/** What outlives a voice swap: the mic, the player and its analysers, and when the session budget runs out. */
type Media = { mic: MediaStream; audio: HTMLAudioElement; ac: AudioContext; inA: AnalyserNode; outA: AnalyserNode; out?: AudioNode; until: number };
type Session = {
  m: Media; pc: RTCPeerConnection; dc: RTCDataChannel; timers: ReturnType<typeof setTimeout>[]; idle?: ReturnType<typeof setTimeout>;
  thinking: boolean; h: LiveHandlers; tune: LiveTune;
  /** Standby per session: a swapped-in session starts over, since the new GPT-Live session also rests until speech. */
  sb: Standby;
};
let s: Session | null = null;
let spare: Media | null = null; // a swapped-out session's media, waiting for its replacement
let gen = 0; // a stop() during connecting makes the late connect bail
let want: LiveTune | null = null; // the visitor's latest picks while live
let tuneT: ReturnType<typeof setTimeout> | undefined;
let tuneGen = 0; // a newer change (or a stop) makes a pending one bail
let wakes: WakeSample[] = []; // last few wake latencies, across sessions

const set = (next: Partial<LiveSnap>) => { snap = { ...snap, ...next }; subs.forEach((f) => f()); };
const buf = new Uint8Array(256);
/** RMS level (0..1, boosted) of one analyser. */
function rms(a: AnalyserNode): number {
  a.getByteTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += ((v - 128) / 128) ** 2;
  return Math.min(1, Math.sqrt(sum / buf.length) * 4);
}

/** The live levels for the orb: the visitor's mic and the voice, plus the phase they imply. Cheap; call per frame. */
export function liveLevels(): { mic: number; out: number } {
  return s ? { mic: rms(s.m.inA), out: rms(s.m.outA) } : { mic: 0, out: 0 };
}

/** Restarts the "nobody is talking" countdown. Only transcripts call it, never standby's pause/resume: speech-like
 *  noise can wake the session without anyone saying a word, and a resume that kept the session alive would let a noisy
 *  room hold it open (and billed) forever. So a quiet session still ends IDLE_MS after the last words, standby or not. */
function touch() {
  if (!s) return;
  clearTimeout(s.idle);
  s.idle = setTimeout(() => stopLive("Voice mode ended after a quiet stretch."), IDLE_MS);
}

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

/** Runs a tool call from the backend and hands the result back so the voice can carry on. */
async function onCall(h: LiveHandlers, it: Item) {
  if (!it.call_id || !it.name || answered.has(it.call_id)) return;
  answered.add(it.call_id);
  const mine = s;
  if (mine) mine.thinking = true;
  let output: string;
  try { output = await h.tool(it.name, it.arguments ?? "{}"); } catch { output = "Rejected: the action failed."; }
  const dc = s === mine ? s?.dc : undefined; // a voice swap since: the call belonged to the old session
  if (!dc || dc.readyState !== "open") return;
  dc.send(JSON.stringify({ type: "response.item.create", item: { type: "function_call_output", call_id: it.call_id, output } }));
  dc.send(JSON.stringify({ type: "response.create" }));
}

/** One event from the data channel. Payload fields are read defensively. */
function onEvent(h: LiveHandlers, raw: string) {
  let e: { type?: string; delta?: string; text?: string; transcript?: string; event?: Inner; response_event?: Inner; data?: Inner; item?: Item; error?: { message?: string } };
  try { e = JSON.parse(raw); } catch { return; }
  const text = e.delta ?? e.text ?? e.transcript ?? "";
  switch (e.type) {
    case "session.started": set({ phase: "ready", message: "" }); touch(); break;
    case "session.input_transcript.delta":
      if (s) s.thinking = true; // the deltas carry no turn boundaries; the agent's transcript groups them (lib/voice-turns)
      if (text) h.transcript("user", text);
      if (text) onStandby("input");
      touch();
      break;
    case "session.output_transcript.delta":
      if (s) s.thinking = false;
      if (text) h.transcript("agent", text);
      if (text) said = (said + text).slice(-SAID_MAX);
      if (text) onStandby("output");
      touch();
      break;
    case "response.event": { // the backend at work; a finished function call is ours to run
      if (s) s.thinking = true;
      const inner = e.event ?? e.response_event ?? e.data;
      if (inner?.type === "response.output_item.done" && inner.item?.type === "function_call") void onCall(h, inner.item);
      break;
    }
    case "response.output_item.done": if (e.item?.type === "function_call") void onCall(h, e.item); break;
    // standby (no payload beyond `type` is documented): the idle timeout paused inference / speech resumed it
    case "session.paused": onStandby("paused"); break;
    case "session.resumed": onStandby("resumed"); break;
    case "session.closed": stopLive(); break;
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
  if (out > 0.04 && s.sb.wokeAt !== null) onStandby("output");
  return out > 0.04 ? "speaking" : mic > 0.12 ? "listening" : s.sb.rest === "resting" ? "resting" : s.thinking ? "thinking" : "ready";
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
    inA.fftSize = outA.fftSize = 256;
    ac.createMediaStreamSource(mic).connect(inA);
    return { mic, audio, ac, inA, outA, until: Date.now() + MAX_MS };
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
  spare = null;
  if (!m) set({ phase: "connecting", message: "Connecting…" });
  let pc: RTCPeerConnection | undefined;
  try {
    const md = m ?? (m = await openMedia());
    pc = new RTCPeerConnection();
    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      md.audio.srcObject = stream;
      // after a page load (resumed session) the browser may block sound until a tap: say so, and the orb unmutes
      md.audio.play().catch(() => set({ muted: true }));
      md.out?.disconnect(); // a swapped-out session's voice
      md.out = md.ac.createMediaStreamSource(stream);
      md.out.connect(md.outA); // listen only; playback stays on the <audio> element
    };
    md.mic.getAudioTracks().forEach((t) => pc!.addTrack(t, md.mic));
    const dc = pc.createDataChannel("oai-events");
    await pc.setLocalDescription(await pc.createOffer());
    // the endpoint wants the full offer, so wait for ICE gathering (bounded)
    await new Promise<void>((done) => {
      if (pc!.iceGatheringState === "complete") return done();
      const t = setTimeout(done, 4000);
      pc!.addEventListener("icegatheringstatechange", () => { if (pc!.iceGatheringState === "complete") { clearTimeout(t); done(); } });
    });
    const history = prefs.history ?? h.history?.(); // read late, so a swap's just-flushed turn is in it
    const res = await fetch("/api/voice/live", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify({ sdp: pc.localDescription?.sdp, ...prefs, history }) });
    const data = (await res.json().catch(() => ({}))) as { sdp?: string; error?: string };
    if (!res.ok || !data.sdp) throw new Error(data.error ?? "Voice mode could not start.");
    if (mine !== gen) throw new Error("");
    await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
    // the budget carries over a swap, so switching voices never buys extra minutes
    const cur: Session = { m: md, pc, dc, timers: [setTimeout(() => stopLive("Voice mode ended after 10 minutes."), Math.max(0, md.until - Date.now()))], thinking: false, h, tune: tuneOf(prefs), sb: standby() };
    s = cur;
    dc.onmessage = (e) => onEvent(h, String(e.data));
    const conn = pc;
    let drop: ReturnType<typeof setTimeout> | undefined;
    conn.onconnectionstatechange = () => {
      const st = conn.connectionState;
      clearTimeout(drop);
      if (s !== cur) return; // already stopped or swapped out (close() closes the connection itself)
      if (st === "failed" || st === "closed") stopLive("Voice mode disconnected.");
      // "disconnected" is often a blip WebRTC recovers from on its own: end only if it lasts
      else if (st === "disconnected") drop = setTimeout(() => { if (s === cur && conn.connectionState !== "connected") stopLive("Voice mode disconnected."); }, RECOVER_MS);
    };
    set({ phase: "ready", message: "", standby: undefined });
    touch();
    schedule(); // picks made while this session was connecting
  } catch (err) {
    // a fresh start's media (openMedia cleans up after itself if it fails partway) or a swap's spare: either way the
    // mic stops and the AudioContext closes, so a failed or refused start never leaks one
    if (m) release(m);
    pc?.close();
    if (mine !== gen) return;
    const denied = (err as Error).name === "NotAllowedError";
    set({ phase: "error", message: denied ? "Microphone blocked. Allow it in your browser." : (err as Error).message || "Voice mode could not start." });
    setTimeout(() => { if (snap.phase === "error") set(OFF); }, 5000);
  }
}

/** Closes the current session's connection and timers; `keep` hands its media to the next session instead of
 *  releasing it. Detaches its handlers first, so the old session's late events can't touch the new one. */
function close(keep: boolean): Session | null {
  const x = s;
  s = null;
  if (!x) return null;
  x.dc.onmessage = null;
  x.pc.onconnectionstatechange = null;
  x.pc.ontrack = null;
  try { if (x.dc.readyState === "open") x.dc.send(JSON.stringify({ type: "session.close" })); } catch { /* closing anyway */ }
  x.timers.forEach(clearTimeout); clearTimeout(x.idle);
  if (keep) spare = x.m; else release(x.m);
  setTimeout(() => x.pc.close(), 300); // give session.close a moment to leave
  return x;
}

/** Ends the session and releases the mic, then closes the open transcript rows (however it ended: a click, Esc, the
 *  timers or a dropped connection); `message` explains why when it ended by itself. */
export function stopLive(message = "") {
  gen++; tuneGen++;
  clearTimeout(tuneT);
  want = null;
  const x = close(false);
  if (spare) { release(spare); spare = null; } // stopped mid-swap
  set({ phase: "off", message, muted: false, standby: undefined });
  x?.h.turnEnd();
  if (message) setTimeout(() => { if (snap.phase === "off") set({ message: "" }); }, 5000);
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
  const next = want, c = liveChange(s.tune, next);
  if (c.t === "append") {
    if (s.dc.readyState !== "open") return;
    // session-wide (delegation_id null): the documented way to steer a live session whose instructions are fixed
    s.dc.send(JSON.stringify({ type: "session.instructions.append", event_id: `tune_${mine}`, delegation_id: null, content: c.text }));
    s.tune = next;
  } else if (c.t === "swap") {
    // the voice is fixed at startup: close this session without ending voice mode, then start one with the new voice
    set({ phase: "switching", message: "", standby: undefined }); // the old session's rest state goes with it
    const x = close(true)!;
    x.h.turnEnd(); // the open turn goes into the history the new session is seeded with
    await startLive(x.h, { voice: next.voice, style: next.style, rate: next.rate, swap: true });
    x.h.refreshUsage?.();
  }
}

/** True while a session is connecting, live or swapping voices. */
export const liveActive = () => !!s || snap.phase === "connecting" || snap.phase === "switching";

/** Resolves once the voice has been quiet for `need` ms (or after `max` ms), e.g. before navigating away mid-answer. */
export async function liveQuiet(max = 8000, need = 700) {
  let quiet = 0;
  for (let t = 0; t < max && quiet < need; t += 100) { await new Promise((r) => setTimeout(r, 100)); quiet = livePhase() === "speaking" ? 0 : quiet + 100; }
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

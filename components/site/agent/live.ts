import { useSyncExternalStore } from "react";
import { adminHeaders } from "@/lib/admin-tab";
import { WAKING_MS, keepSample, standby, standbyStep, type Standby, type StandbyEvent, type WakeSample } from "@/lib/voice-standby";

/** Voice mode: one live voice session over WebRTC (mic up, voice down, events on the "oai-events" data channel), as a
 *  module-level store like ./speech. /api/voice/live trades the browser's offer for OpenAI's answer, so the key never
 *  reaches the page. Transcripts go to the handler the agent registers; levels feed the orb. Sessions are billed by
 *  the minute, so one ends itself after MAX_MS, or IDLE_MS with nobody talking. Between turns the server parks it in
 *  standby (cheaper; /api/voice/live sets the idle timeout) and speech wakes it: `standby` in the snapshot says so. */

export type Phase = "off" | "connecting" | "ready" | "listening" | "thinking" | "speaking" | "resting" | "error";
/** `standby`: "resting" while GPT-Live is paused, "waking" for a moment after it resumes; unset otherwise. */
export type LiveSnap = { phase: Phase; message: string; muted?: boolean; standby?: "resting" | "waking" };
export type LiveHandlers = {
  /** One transcript delta. Full duplex, so the two speakers' deltas can interleave; there is no end-of-turn event. */
  transcript: (who: "user" | "agent", delta: string) => void;
  /** Voice mode ended: close the open rows and log what is left. Called once by stopLive. */
  turnEnd: () => void;
  /** Runs one tool call on the page (validated by the server first) and resolves to the result text for the model. */
  tool: (name: string, args: string) => Promise<string>;
  /** The conversation so far as plain text, so a new session (or one resumed after a page load) continues it. */
  history?: () => string;
  /** Called once a start attempt settles, so the status bar can show the voice window. */
  refreshUsage?: () => void;
};
export type LivePrefs = { voice: string; style: string; rate: number; history?: string };
/** sessionStorage flag: voice mode was on when the page navigated (recruiter mode), so the next page resumes it. */
export const RESUME_KEY = "rithvik-live-resume";

const MAX_MS = 10 * 60_000;
const IDLE_MS = 2 * 60_000;
/** How long a "disconnected" connection gets to recover before the session ends. */
const RECOVER_MS = 5000;
const OFF: LiveSnap = { phase: "off", message: "" };
const subs = new Set<() => void>();
let snap: LiveSnap = OFF;
let s: {
  pc: RTCPeerConnection; dc: RTCDataChannel; mic: MediaStream; audio: HTMLAudioElement; ac: AudioContext;
  inA: AnalyserNode; outA: AnalyserNode; timers: ReturnType<typeof setTimeout>[]; idle?: ReturnType<typeof setTimeout>;
  thinking: boolean; h: LiveHandlers; sb: Standby;
} | null = null;
let wakes: WakeSample[] = []; // last few wake latencies, across sessions
let gen = 0; // a stop() during connecting makes the late connect bail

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
  return s ? { mic: rms(s.inA), out: rms(s.outA) } : { mic: 0, out: 0 };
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

type Item = { type?: string; call_id?: string; name?: string; arguments?: string };
type Inner = { type?: string; item?: Item };
const answered = new Set<string>(); // a call can surface in more than one event shape; answer it once

/** Runs a tool call from the backend and hands the result back so the voice can carry on. */
async function onCall(h: LiveHandlers, it: Item) {
  if (!it.call_id || !it.name || answered.has(it.call_id)) return;
  answered.add(it.call_id);
  if (s) s.thinking = true;
  let output: string;
  try { output = await h.tool(it.name, it.arguments ?? "{}"); } catch { output = "Rejected: the action failed."; }
  const dc = s?.dc;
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
 *  standby it is "resting" (never "thinking" or "ready"). The first audible output after a wake ends that wake's
 *  latency clock here, since audio can start before its transcript does. */
export function livePhase(): Phase {
  if (!s || snap.phase === "connecting" || snap.phase === "off" || snap.phase === "error") return snap.phase;
  const { mic, out } = liveLevels();
  if (out > 0.04 && s.sb.wokeAt !== null) onStandby("output");
  return out > 0.04 ? "speaking" : mic > 0.12 ? "listening" : s.sb.rest === "resting" ? "resting" : s.thinking ? "thinking" : "ready";
}

/** Starts a voice session (call from a click: it asks for the mic). Resolves once connected or failed. */
export async function startLive(h: LiveHandlers, prefs: LivePrefs) {
  if (s || snap.phase === "connecting") return;
  const mine = ++gen;
  set({ phase: "connecting", message: "Connecting…" });
  let mic: MediaStream | undefined, pc: RTCPeerConnection | undefined, ac: AudioContext | undefined;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    pc = new RTCPeerConnection();
    const audio = new Audio();
    audio.autoplay = true;
    const ctx = (ac = new AudioContext()); // also held outside, so a failed start can close it
    void ctx.resume();
    const inA = ctx.createAnalyser(), outA = ctx.createAnalyser();
    inA.fftSize = outA.fftSize = 256;
    ctx.createMediaStreamSource(mic).connect(inA);
    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      audio.srcObject = stream;
      // after a page load (resumed session) the browser may block sound until a tap: say so, and the orb unmutes
      audio.play().catch(() => set({ muted: true }));
      ctx.createMediaStreamSource(stream).connect(outA); // listen only; playback stays on the <audio> element
    };
    mic.getAudioTracks().forEach((t) => pc!.addTrack(t, mic!));
    const dc = pc.createDataChannel("oai-events");
    await pc.setLocalDescription(await pc.createOffer());
    // the endpoint wants the full offer, so wait for ICE gathering (bounded)
    await new Promise<void>((done) => {
      if (pc!.iceGatheringState === "complete") return done();
      const t = setTimeout(done, 4000);
      pc!.addEventListener("icegatheringstatechange", () => { if (pc!.iceGatheringState === "complete") { clearTimeout(t); done(); } });
    });
    const res = await fetch("/api/voice/live", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify({ sdp: pc.localDescription?.sdp, ...prefs }) });
    const data = (await res.json().catch(() => ({}))) as { sdp?: string; error?: string };
    if (!res.ok || !data.sdp) throw new Error(data.error ?? "Voice mode could not start.");
    if (mine !== gen) throw new Error("");
    await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
    s = { pc, dc, mic, audio, ac: ctx, inA, outA, timers: [setTimeout(() => stopLive("Voice mode ended after 10 minutes."), MAX_MS)], thinking: false, h, sb: standby() };
    dc.onmessage = (m) => onEvent(h, String(m.data));
    const conn = pc;
    let drop: ReturnType<typeof setTimeout> | undefined;
    conn.onconnectionstatechange = () => {
      const st = conn.connectionState;
      clearTimeout(drop);
      if (s?.pc !== conn) return; // already stopped (stopLive closes the connection itself)
      if (st === "failed" || st === "closed") stopLive("Voice mode disconnected.");
      // "disconnected" is often a blip WebRTC recovers from on its own: end only if it lasts
      else if (st === "disconnected") drop = setTimeout(() => { if (s?.pc === conn && conn.connectionState !== "connected") stopLive("Voice mode disconnected."); }, RECOVER_MS);
    };
    set({ phase: "ready", message: "" });
    touch();
  } catch (err) {
    mic?.getTracks().forEach((t) => t.stop());
    pc?.close();
    void ac?.close().catch(() => {}); // one AudioContext per attempt: a failed or refused start must not leak it
    if (mine !== gen) return;
    const denied = (err as Error).name === "NotAllowedError";
    set({ phase: "error", message: denied ? "Microphone blocked. Allow it in your browser." : (err as Error).message || "Voice mode could not start." });
    setTimeout(() => { if (snap.phase === "error") set(OFF); }, 5000);
  }
}

/** Ends the session and releases the mic, then closes the open transcript rows (however it ended: a click, Esc, the
 *  timers or a dropped connection); `message` explains why when it ended by itself. */
export function stopLive(message = "") {
  gen++;
  const x = s;
  s = null;
  if (x) {
    try { if (x.dc.readyState === "open") x.dc.send(JSON.stringify({ type: "session.close" })); } catch { /* closing anyway */ }
    x.timers.forEach(clearTimeout); clearTimeout(x.idle);
    x.mic.getTracks().forEach((t) => t.stop());
    x.audio.srcObject = null;
    void x.ac.close().catch(() => {});
    setTimeout(() => x.pc.close(), 300); // give session.close a moment to leave
  }
  set({ phase: "off", message, muted: false, standby: undefined });
  x?.h.turnEnd();
  if (message) setTimeout(() => { if (snap.phase === "off") set({ message: "" }); }, 5000);
}

/** True while a session is connecting or live. */
export const liveActive = () => !!s || snap.phase === "connecting";

/** Resolves once the voice has been quiet for a moment (or after 8 s), e.g. before navigating away mid-answer. */
export async function liveQuiet() {
  let quiet = 0;
  for (let t = 0; t < 8000 && quiet < 700; t += 100) { await new Promise((r) => setTimeout(r, 100)); quiet = livePhase() === "speaking" ? 0 : quiet + 100; }
}

/** Starts sound the browser held back (autoplay after a page load); call from a tap. */
export function unmuteLive() {
  if (!s) return;
  void s.audio.play().catch(() => {});
  void s.ac.resume().catch(() => {});
  set({ muted: false });
}

/** Voice-mode state for the UI. */
export function useLive(): LiveSnap {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => OFF);
}

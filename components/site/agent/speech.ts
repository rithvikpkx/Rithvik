import { useSyncExternalStore } from "react";
import { adminHeaders } from "@/lib/admin-tab";
import { BASE_RATE, clampRate, pickStyle, pickVoice, previewUrl, speakable, type StyleId } from "@/lib/voice";
import { lag, lagLine, readBands, type Bands } from "@/lib/voice-audio";

/** Spoken replies as a tiny module-level store, so the agent's state machine can call `speak(answer)` /
 *  `stopSpeaking()` without any prop plumbing, and the voice controls can subscribe to the same state.
 *  Voice, style and rate are the visitor's picks, persisted per browser. (Voice mode is GPT-Live: ./live.ts.) */

const KEY = "rithvik-agent-speaker";
const PREFS = "rithvik-agent-voice";
export type Snap = { on: boolean; speaking: boolean; voice: string; style: StyleId; rate: number };

const OFF: Snap = { on: false, speaking: false, voice: "marin", style: "upbeat", rate: 1 };
const subs = new Set<() => void>();
let snap: Snap = OFF;
let loaded = false;
let audio: HTMLAudioElement | null = null;
let ctl: AbortController | null = null;
let url: string | null = null;
let served = 1; // the native speed the playing clip was spoken at (X-Speech-Speed); playbackRate makes up the rest
let gen = 0; // bumps on every start/stop so a slow fetch can't play over a newer request
/** The tap that lets the settings card's blob follow what plays: one AudioContext and analyser per page, made on the
 *  first play, the playing element routed through them (to the speakers), suspended after IDLE_MS of nothing. */
let ac: AudioContext | null = null, an: AnalyserNode | null = null, src: MediaElementAudioSourceNode | null = null;
let idleT: ReturnType<typeof setTimeout> | undefined;
const IDLE_MS = 5000, RESUME_MS = 150;
const delay = lagLine();

const set = (next: Partial<Snap>) => { snap = { ...snap, ...next }; subs.forEach((f) => f()); };

/** Reads the persisted toggle and picks once, on the first client use (storage can throw in private windows). */
function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) || "{}") as Partial<Snap>;
    snap = { ...snap, on: localStorage.getItem(KEY) === "1", voice: pickVoice(p.voice), style: pickStyle(p.style), rate: clampRate(p.rate ?? 1) };
  } catch { /* defaults */ }
}

/** Halts playback and any in-flight /api/speak request. Safe to call anytime. */
export function stopSpeaking() {
  gen++;
  ctl?.abort();
  ctl = null;
  if (audio) { audio.pause(); audio.src = ""; audio = null; }
  if (url) { URL.revokeObjectURL(url); url = null; }
  if (src) { src.disconnect(); src = null; }
  delay.at.length = delay.b.length = 0;
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (!src) void ac?.suspend().catch(() => {}); }, IDLE_MS); // nothing playing: let the audio thread rest
  if (snap.speaking) set({ speaking: false });
}

/** Routes `el` through the analyser once the shared context runs. The context is made and resumed here, so call it
 *  before the first await of a click when it can be. If it isn't running within RESUME_MS (Safari without a gesture),
 *  `el` plays untapped and the blob stays calm: routing it through a suspended context would silence it. */
async function tap(el: HTMLAudioElement, mine: number): Promise<void> {
  try {
    if (!ac) { ac = new AudioContext(); an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.5; an.connect(ac.destination); }
    clearTimeout(idleT);
    const x = ac, ok = await Promise.race([x.resume().then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), RESUME_MS))]);
    if (!ok || x.state !== "running" || mine !== gen || audio !== el || !an) return;
    src = x.createMediaElementSource(el);
    src.connect(an);
  } catch { /* no Web Audio: it plays untapped */ }
}

/** What is playing right now as loudness and speech bands, read the context's output latency late so the blob moves
 *  with what is heard; null when nothing tapped is playing. Call per frame. */
export function speechAudio(): Bands | null {
  if (!src || !an || !ac) return null;
  return lag(delay, performance.now() / 1000, readBands(an), Math.min(0.3, (ac.outputLatency || 0) + (ac.baseLatency || 0)));
}

/** Turns spoken replies on or off (persisted); turning off also silences whatever is playing. */
export function setSpeaker(on: boolean) {
  load();
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not persisted */ }
  if (!on) stopSpeaking();
  set({ on });
}

/** Updates the voice, style or speed (persisted). Speed also applies to a reply already playing. */
export function setVoicePrefs(p: Partial<Pick<Snap, "voice" | "style" | "rate">>) {
  load();
  set({ voice: pickVoice(p.voice ?? snap.voice), style: pickStyle(p.style ?? snap.style), rate: clampRate(p.rate ?? snap.rate) });
  if (audio) audio.playbackRate = (snap.rate * BASE_RATE) / served;
  try { localStorage.setItem(PREFS, JSON.stringify({ voice: snap.voice, style: snap.style, rate: snap.rate })); } catch { /* not persisted */ }
}

/** Speaks a completed answer when the speaker is on (`force` speaks regardless, for the picker's preview).
 *  Replaces any current utterance; failures are silent (voice is a bonus, never an error in the transcript). */
export async function speak(text: string, force = false) {
  load();
  stopSpeaking();
  // Without a prior gesture the browser would block playback anyway; don't spend a TTS call on it.
  if ((!snap.on && !force) || navigator.userActivation?.hasBeenActive === false) return;
  const input = speakable(text);
  if (!input) return;
  const mine = ++gen;
  ctl = new AbortController();
  set({ speaking: true });
  try {
    const res = await fetch("/api/speak", {
      method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() },
      body: JSON.stringify({ text: input, voice: snap.voice, style: snap.style, rate: snap.rate }), signal: ctl.signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob(); // a few KB of mp3; simpler than MediaSource streaming
    if (mine !== gen) return;
    served = Number(res.headers.get("X-Speech-Speed")) || 1;
    url = URL.createObjectURL(blob);
    audio = new Audio(url);
    audio.playbackRate = (snap.rate * BASE_RATE) / served; // the rest of the speed, applied here (pitch is preserved): a slider move costs no extra TTS call
    audio.onended = stopSpeaking;
    await tap(audio, mine); // after a fetch there is no gesture to keep, so tap first and play through it
    if (mine !== gen) return;
    await audio.play();
  } catch {
    if (mine === gen) stopSpeaking();
  }
}

/** Plays a voice's stored preview clip (a static file: no TTS call), at the visitor's speed. Like speak(), it replaces
 *  whatever is playing and sets `speaking` while it plays, so the settings card's blob talks along. */
export async function previewVoice(voice: string) {
  load();
  stopSpeaking();
  const mine = ++gen;
  set({ speaking: true });
  try {
    served = 1; // recorded at native speed: all of the visitor's rate is playbackRate
    audio = new Audio(previewUrl(voice));
    audio.playbackRate = snap.rate * BASE_RATE;
    audio.onended = stopSpeaking;
    const playing = audio.play(); // first, inside the click (Safari's gesture)
    void tap(audio, mine); // reroutes within the clip's leading silence (50-700 ms in public/voice-previews), so no glitch
    await playing;
  } catch {
    if (mine === gen) stopSpeaking();
  }
}

/** Voice state for the UI: the speaker toggle, whether audio is in flight/playing, and the picks. */
export function useSpeaker(): Snap {
  return useSyncExternalStore(
    (f) => { subs.add(f); return () => { subs.delete(f); }; },
    () => { load(); return snap; },
    () => OFF,
  );
}

/** The visitor's speed pick (1 = normal), read outside React: how long a narrated line takes to say. */
export function speechRate(): number {
  load();
  return snap.rate;
}

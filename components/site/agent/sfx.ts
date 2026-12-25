import { useSyncExternalStore } from "react";
import { MASTER, SOUNDS, THROTTLE_MS, sfxGain, type Sound, type SoundName } from "@/lib/sfx";
import { liveLevels, livePhase } from "./live";

/** Sound effects for RAG's own actions (lib/sfx has the sounds and the gain rule), as a module store like ./cursor.
 *  One AudioContext, made lazily inside a gesture (Safari only lets a page start audio from one): a press or key in the
 *  agent dock (or any [data-sfx] control), or a play() while the browser still counts a recent click as active. Each
 *  play() builds its own short-lived nodes into one master gain. On by default; the mute is remembered per browser.
 *  The context closes on pagehide, like the record player's. Ordinary browsing never makes a sound: only RAG's
 *  actions call play(). */

const KEY = "rithvik-sfx";
/** A gesture inside these may create the AudioContext: the visitor is talking to RAG. */
const GESTURE_SCOPE = ".agent, [data-sfx]";
const subs = new Set<() => void>();
let on: boolean | null = null;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
const last = new Map<SoundName, number>(); // when each sound last played, for the throttle

/** Whether sound effects are on (default on; the mute is persisted per browser). */
export function sfxOn(): boolean {
  if (typeof window === "undefined") return true; // the server never plays, and must not cache a guess
  if (on === null) { try { on = localStorage.getItem(KEY) !== "0"; } catch { on = true; } }
  return on;
}
/** Turns sound effects on or off (remembered per browser). */
export function setSfx(v: boolean) {
  on = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* not remembered */ }
  subs.forEach((f) => f());
}
/** Sound-effects state for the UI. */
export function useSfx(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, sfxOn, () => true);
}

/** The AudioContext, created or resumed now: call only inside a gesture. Null where Web Audio is unavailable. */
function ensure(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = MASTER;
      master.connect(ctx.destination);
    }
    // "suspended" (made before a gesture), or Safari's "interrupted" (a call, another app's audio)
    if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}
/** Gesture listener (capture, so nothing can swallow it first): a press or key aimed at RAG unlocks audio. */
function arm(e: Event) {
  if (!sfxOn()) return;
  if (ctx || (e.target instanceof Element && e.target.closest(GESTURE_SCOPE))) ensure(); // an existing one may need a resume
}
/** Releases the context when the page goes away; a page restored from the back/forward cache makes a new one. */
function shut() {
  void ctx?.close().catch(() => {});
  ctx = master = noise = null;
}
if (typeof window !== "undefined") {
  // a touch only counts as a gesture when it lifts (pointerup / touchend), so a tap's pointerdown alone would leave the
  // context suspended for good on phones; a mouse counts from pointerdown, a key from keydown
  for (const t of ["pointerdown", "pointerup", "touchend", "keydown"]) addEventListener(t, arm, true);
  addEventListener("pagehide", shut);
}

/** Half a second of white noise, made once per context, for the whoosh. */
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise;
  noise = c.createBuffer(1, Math.round(c.sampleRate / 2), c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

/** Schedules one note of `s` at `at` (context seconds) gliding f0 -> f1, at `gain`, into the master. */
function note(c: AudioContext, out: AudioNode, s: Sound, f0: number, f1: number, at: number, gain: number) {
  const len = (s.attackMs + s.decayMs) / 1000, end = at + len + 0.02;
  const env = c.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + s.attackMs / 1000);
  env.gain.exponentialRampToValueAtTime(0.0001, at + len); // exponential: no click at the tail
  env.connect(out);
  const srcs: AudioScheduledSourceNode[] = [];
  if (s.noise) {
    const src = c.createBufferSource(), bp = c.createBiquadFilter();
    src.buffer = noiseBuffer(c);
    bp.type = "bandpass";
    bp.Q.value = s.q ?? 1;
    bp.frequency.setValueAtTime(f0, at);
    bp.frequency.exponentialRampToValueAtTime(f1, at + len);
    src.connect(bp).connect(env);
    srcs.push(src);
  } else {
    for (const [mult, g] of [[1, 1], ...(s.partial ? [[s.partial, 1 / 3]] : [])]) {
      const o = c.createOscillator(), pg = c.createGain();
      o.type = s.wave ?? "sine";
      o.frequency.setValueAtTime(f0 * mult, at);
      o.frequency.exponentialRampToValueAtTime(f1 * mult, at + len);
      pg.gain.value = g;
      o.connect(pg).connect(env);
      srcs.push(o);
    }
  }
  for (const x of srcs) { x.start(at); x.stop(end); }
  srcs[0].onended = () => env.disconnect(); // the whole note's graph is released with it
}

/** Plays one earcon, unless muted, throttled (the same sound within THROTTLE_MS), audio isn't unlocked yet, or the
 *  voice says not now: silent while the visitor talks or the session rests, half volume while RAG speaks. */
export function play(name: SoundName) {
  if (typeof window === "undefined" || !sfxOn()) return;
  const now = performance.now();
  if (now - (last.get(name) ?? -Infinity) < THROTTLE_MS) return;
  last.set(name, now);
  // no context yet: only a click that is still "active" may make one (Safari's gesture rule)
  const c = ctx ?? (navigator.userActivation?.isActive ? ensure() : null);
  if (!c || !master || c.state !== "running") return; // a suspended context would play this late, out of step
  const s = SOUNDS[name], { mic, out } = liveLevels();
  const gain = s.gain * sfxGain(1, { mic, out, resting: livePhase() === "resting" });
  if (gain <= 0) return;
  const at = c.currentTime + 0.005;
  note(c, master, s, s.freq[0], s.freq[1], at, gain);
  if (s.then) note(c, master, s, s.then.freq, s.then.freq, at + s.then.afterMs / 1000, gain);
}

/** One tick: a tour stop (and anything else stepping through stops). */
export const tick = () => play("tick");

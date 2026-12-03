/** Earcons for RAG's own actions: a soft click on each cursor press, a faint whoosh on long glides, a chime when an
 *  action lands, a tick per tour stop, and a rising or falling pair at voice start and stop. Synthesized with Web Audio
 *  (components/site/agent/sfx.ts), so no asset files and no CSP change; this module is only the parameters and the
 *  gain rule. Pure: no DOM, so it tests under plain node. */

export type SoundName = "click" | "whoosh" | "landed" | "tick" | "start" | "stop";
type Wave = "sine" | "triangle" | "square" | "sawtooth";

/** One sound: an oscillator gliding `freq[0]` to `freq[1]` Hz (or, with `noise`, white noise through a band-pass whose
 *  centre glides between the two), an attack/decay envelope in ms, its own gain (0..1, before the master), and an
 *  optional second partial at `partial` times the pitch, a third as loud. `delay` staggers a note within a pair. */
export type Sound = {
  wave?: Wave; noise?: boolean; freq: [number, number]; q?: number;
  attackMs: number; decayMs: number; gain: number; partial?: number;
  /** A second note after this many ms (the start/stop pairs), at `then` Hz. */
  then?: { afterMs: number; freq: number };
};

/** The master gain: quiet on purpose, these accompany speech and clicks. */
export const MASTER = 0.12;
/** The same sound plays at most once in this long, so a burst of actions doesn't chatter. */
export const THROTTLE_MS = 80;

export const SOUNDS: Record<SoundName, Sound> = {
  click: { wave: "triangle", freq: [1800, 900], attackMs: 2, decayMs: 45, gain: 0.55 },
  whoosh: { noise: true, freq: [500, 2600], q: 0.9, attackMs: 140, decayMs: 260, gain: 0.35 },
  landed: { wave: "sine", freq: [1318.5, 1318.5], attackMs: 4, decayMs: 420, gain: 0.45, partial: 2 }, // E6 with an octave
  tick: { wave: "sine", freq: [2400, 2200], attackMs: 1, decayMs: 28, gain: 0.3 },
  start: { wave: "sine", freq: [659.3, 659.3], attackMs: 6, decayMs: 160, gain: 0.4, then: { afterMs: 90, freq: 987.8 } }, // E5 then B5: rising
  stop: { wave: "sine", freq: [987.8, 987.8], attackMs: 6, decayMs: 160, gain: 0.4, then: { afterMs: 90, freq: 659.3 } },  // falling
};

/** Levels above these mean the visitor is talking (mic) or RAG is speaking (output), as live.ts's livePhase reads them. */
const MIC_LOUD = 0.12, OUT_LOUD = 0.04;

/** The gain to play at, from `base`: silent while the visitor talks (an earcon must never sound like speech to the
 *  mic) or while the voice session rests (a sound can't wake standby), halved while RAG speaks (ducking). */
export function sfxGain(base: number, l: { mic: number; out: number; resting?: boolean }): number {
  if (l.resting || l.mic > MIC_LOUD) return 0;
  return l.out > OUT_LOUD ? base / 2 : base;
}

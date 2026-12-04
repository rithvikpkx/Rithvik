/** Voice audio to blob motion, pure: an AnalyserNode's byte spectrum becomes a loudness and three speech bands
 *  (bandsOf / readBands), a short delay line lines them up with what the speaker is actually playing (lag), and a
 *  follower turns them into the blob's targets (follow): size and surface from loudness with a quicker attack than
 *  release, a gentle kick on each syllable onset, squash from the spectral tilt. Every tuning lives in TUNE. Silence
 *  maps to a calm blob, so a clip's leading silence keeps it still. No DOM, so it tests under plain node. */

/** How many fine bands drive the blob's surface, log-spaced over speech (FINE_HZ). */
export const FINE = 12;
export const FINE_HZ: [number, number] = [90, 8000];
/** One frame of a voice's audio: overall loudness and three speech bands, plus FINE log-spaced fine bands that shape
 *  the surface, each 0..1 (0 is silence). */
export type Bands = { level: number; low: number; mid: number; high: number; fine: readonly number[] };
const ZEROS: readonly number[] = Object.freeze(new Array(FINE).fill(0));
export const SILENT: Bands = { level: 0, low: 0, mid: 0, high: 0, fine: ZEROS };

/** The knobs, in one place. Times are seconds; gains are what full loudness adds to a blob target. */
export const TUNE = {
  /** Band edges (Hz): voicing and the vowel's body, the formants that carry the words, consonants and sibilants. */
  edges: [[100, 500], [500, 2000], [2000, 6000]] as [number, number][],
  /** Byte spectra are dB mapped to 0..255 (an analyser's default -100..-30 dB): below `floor` is room tone or
   *  silence, at `full` loud speech. */
  floor: 0.3, full: 0.75,
  /** How the bands weigh into the loudness. */
  weights: [0.35, 0.45, 0.2] as [number, number, number],
  attack: 0.07, release: 0.24, // the envelope: it rises faster than it falls, so it reads as following the voice
  slow: 0.45, // the slower average an onset is measured against
  onset: 0.18, gap: 0.26, // a syllable onset: the envelope this far above its slow average, at most once per gap
  kickDecay: 0.32, // how long an onset's swell lingers
  turn: 0.5, // how far an onset turns the wobble axis (radians at full strength)
  scale: 0.045, amp: 0.15, ampRest: 0.06, spike: 0.035, bright: 0.015, flow: 0.55, flowRest: 0.4, squash: 0.03,
  /** The springs the stage runs the targets through: soft, well damped. */
  spring: { k: 0.06, damp: 0.84 },
  /** The fine bands' envelopes: a fast attack so a sound shows at once, a slower release so it reads; each band is
   *  measured against its own recent peak (falling `peakFall` per second, never below `peakFloor`), so a quiet band
   *  of this voice still moves its part of the surface. */
  fineAttack: 0.03, fineRelease: 0.16, peakFall: 0.25, peakFloor: 0.35,
} as const;

const clamp01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0); // NaN falls to 0 too

/** The fine bands' edges (Hz): FINE log-spaced bands over FINE_HZ (90, 131, 190 … 5490, 8000). */
export const FINE_EDGES: [number, number][] = Array.from({ length: FINE }, (_, i) => {
  const [a, b] = FINE_HZ, r = b / a;
  return [a * r ** (i / FINE), a * r ** ((i + 1) / FINE)];
});

/** Loudness and bands from a byte spectrum whose bins span fromHz..toHz evenly (an analyser: 0..sampleRate/2; the
 *  ElevenLabs SDK's voice-range arrays: 100..8000). Empty or degenerate input is silence. */
export function bandsOf(spec: ArrayLike<number>, fromHz: number, toHz: number): Bands {
  const n = spec?.length ?? 0;
  if (!n || !(toHz > fromHz)) return SILENT;
  const per = n / (toHz - fromHz);
  const band = ([a, b]: [number, number]) => {
    const i0 = Math.max(0, Math.floor((a - fromHz) * per)), i1 = Math.min(n, Math.max(Math.ceil((b - fromHz) * per), Math.floor((a - fromHz) * per) + 1));
    if (i1 <= i0) return 0;
    let sum = 0;
    for (let i = i0; i < i1; i++) sum += spec[i] || 0;
    // dB bytes already read perceptually; the floor cuts room tone and digital silence to zero
    return clamp01((sum / (i1 - i0) / 255 - TUNE.floor) / (TUNE.full - TUNE.floor));
  };
  const [low, mid, high] = TUNE.edges.map(band);
  const [wl, wm, wh] = TUNE.weights;
  return { level: clamp01(wl * low + wm * mid + wh * high), low, mid, high, fine: FINE_EDGES.map(band) };
}

/** What readBands needs of an AnalyserNode. */
export type Spectral = { frequencyBinCount: number; context: { sampleRate: number }; getByteFrequencyData(b: Uint8Array<ArrayBuffer>): void };
let scratch = new Uint8Array(0);
/** The bands of one analyser right now (one reused buffer, so a per-frame call allocates nothing). */
export function readBands(a: Spectral): Bands {
  if (scratch.length !== a.frequencyBinCount) scratch = new Uint8Array(a.frequencyBinCount);
  a.getByteFrequencyData(scratch);
  return bandsOf(scratch, 0, a.context.sampleRate / 2);
}

/** A short delay line: the analyser hears audio before the speaker plays it (the output latency), so the blob reads the
 *  sample from `lag` seconds ago and moves with what is heard. */
export type Lag = { at: number[]; b: Bands[] };
export const lagLine = (): Lag => ({ at: [], b: [] });
const LAG_GAP = 0.5; // seconds without a reading that mean the reader paused (unmounted, a new session)
/** Pushes the reading taken at `t` (seconds) and returns the newest one at least `lag` old (silence until there is one).
 *  After a pause in readings (or time running backwards) the line starts over, so a stale reading never comes back. */
export function lag(l: Lag, t: number, b: Bands, lagS: number): Bands {
  const last = l.at.length ? l.at[l.at.length - 1] : t;
  if (t < last || t - last > LAG_GAP) l.at.length = l.b.length = 0; // the old readings are of audio long gone
  l.at.push(t); l.b.push(b);
  let i = -1;
  for (let j = l.at.length - 1; j >= 0; j--) if (t - l.at[j] >= lagS) { i = j; break; }
  if (i > 0) { l.at.splice(0, i); l.b.splice(0, i); } // older ones are never needed again
  return i < 0 ? SILENT : l.b[0];
}

/** The follower's memory: the envelope, its slow average, the lingering onset swell, the onset latch, the axis, and
 *  per fine band its envelope and recent peak. */
export type Follow = { env: number; slow: number; kick: number; since: number; armed: boolean; turn: number; fine: number[]; peak: number[] };
export const follower = (): Follow => ({ env: 0, slow: 0, kick: 0, since: Infinity, armed: true, turn: 0, fine: new Array(FINE).fill(0), peak: new Array(FINE).fill(TUNE.peakFloor) });
/** One frame's blob targets: `level` the envelope, `onset` this frame's onset strength (0 for none), then scale, amp,
 *  spike, flow (surface speed), sq (squash), turn (the wobble axis, radians) and `fine`, each fine band's envelope
 *  (0..1, against that band's own recent peak): the shader turns them into swells, lobes, bumps and spikes. */
export type Motion = { level: number; onset: number; scale: number; amp: number; spike: number; flow: number; sq: number; turn: number; fine: readonly number[] };

/** Advances the follower by `dt` seconds with this frame's bands and returns the blob's targets. Silence is calm: scale
 *  1, a small resting amp, no spike, a slow surface. Mutates `f`. */
export function follow(f: Follow, b: Bands, dt: number): Motion {
  const T = TUNE, d = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0)), x = clamp01(b?.level);
  f.env += (x - f.env) * (1 - Math.exp(-d / (x > f.env ? T.attack : T.release)));
  f.slow += (x - f.slow) * (1 - Math.exp(-d / T.slow));
  f.kick *= Math.exp(-d / T.kickDecay);
  f.since += d;
  const rise = f.env - f.slow;
  let onset = 0;
  if (f.armed && rise > T.onset && f.since > T.gap) {
    onset = clamp01(rise * 2);
    f.kick = Math.max(f.kick, onset); f.since = 0; f.armed = false; f.turn += onset * T.turn;
  } else if (rise < T.onset * 0.5) f.armed = true; // re-arm only once the swell has passed: one kick per syllable
  const raw = b?.fine ?? ZEROS;
  for (let i = 0; i < FINE; i++) {
    const v = clamp01(raw[i]);
    f.peak[i] = Math.max(v, f.peak[i] - T.peakFall * d, T.peakFloor);
    const x2 = v / f.peak[i];
    f.fine[i] += (x2 - f.fine[i]) * (1 - Math.exp(-d / (x2 > f.fine[i] ? T.fineAttack : T.fineRelease)));
  }
  const e = f.env, tilt = clamp01(b?.low) - clamp01(b?.high);
  return {
    level: e, onset, scale: 1 + e * T.scale, amp: T.ampRest + e * T.amp,
    spike: f.kick * T.spike + clamp01(b?.high) * e * T.bright, flow: T.flowRest + e * T.flow, sq: tilt * e * T.squash, turn: f.turn, fine: f.fine,
  };
}

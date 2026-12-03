import { setVoice } from "@/lib/shader/runtime";
import { MOOD_MS, PULSE_MS, RELEASE_MS, attackMs, firesPulse, follow, holdMood, livingFrom, moodHold, moodLabel, moodOf, shapeLevel, slew, toolWorked, type MoodLabel } from "@/lib/agent/mood";
import { liveActive, liveSaid, type Phase } from "./live";

/** The living site: while RAG speaks, the page breathes with its voice, and its mood (read locally from its own last
 *  words, lib/agent/mood) tints how. This module is the DOM half. Voice.tsx's frame loop calls pulseTick() every frame
 *  of voice mode; it smooths the level, limits how fast anything may change (no strobes), and hands the result to
 *  - shader looks, as the built-in `u_voice` uniform (lib/shader/runtime setVoice; Corsa polls voiceLevel()), and
 *  - looks styled from CSS (CSS_LOOKS), as `--rag-out` (0..1) and `--rag-mood` (-1 thinking .. 1 excited) on <html>,
 *    with `data-rag-live` on <html> exactly while they are set, so such a look adds nothing to the page otherwise;
 *  `data-rag-mood` ("excited" | "thinking") is set on <html> for every look. Nothing moves in performance mode or under
 *  reduced motion. Only the output level and RAG's own transcript are read; nothing is stored or sent. */

/** The looks (`<html data-design>`) whose stylesheet reads `--rag-out`: Classic, which every palette renders with. Only
 *  these get the per-frame style writes, because a custom property changing on <html> restyles the whole page. */
const CSS_LOOKS = new Set(["classic"]);

const LIVING_KEY = "rithvik-living";
/** The rollout switch. false: only a browser that opted in sees the living site (`?living=1` once, kept as
 *  localStorage["rithvik-living"] = "1"; `?living=0` opts back out). Change this one line to true to turn it on for
 *  everyone. */
const LIVING_FOR_ALL = false;
let living: boolean | undefined;

/** True when the living site is switched on for this browser. Decided once per page load. */
export function livingOn(): boolean {
  if (living !== undefined) return living;
  let param: string | null = null, stored: string | null = null;
  try {
    param = new URLSearchParams(location.search).get("living");
    if (param === "1" || param === "0") localStorage.setItem(LIVING_KEY, param); // the link's choice outlives the link
    stored = localStorage.getItem(LIVING_KEY);
  } catch { /* storage blocked: the link (for this page) or the default decides */ }
  return (living = livingFrom(param, stored, LIVING_FOR_ALL));
}
if (typeof window !== "undefined") livingOn(); // read the link now: a later in-site navigation may drop its query

const FRESH_MS = 3000; // words older than this no longer colour the mood
const TOOL_MS = 2000; // how long a tool call that worked lifts excitement
const END_MS = 600; // the fade once voice mode ends
const CSS_MIN_MS = 1000 / 30; // style writes on <html> restyle the page: at most 30 a second
const REST = 0.004; // below this a fading value is simply zero

type Four = [number, number, number, number];
let level = 0, excite = 0, think = 0, pulse = 0; // smoothed targets: level, the two moods, a pulse
let shown: Four = [0, 0, 0, 0]; // what the page actually gets: the targets through the no-strobe limiter
let active = false; // something non-zero is on the page
let lastAt = 0, said = "", saidAt = 0, toolAt = -Infinity;
let hold = moodHold(), label: MoodLabel = "";
let cssOut = "", cssMood = "", cssAt = 0;
let ending: ReturnType<typeof setTimeout> | undefined;

/** Calm = reduced motion or performance mode (`html.lite`), read live so a toggle mid-sentence takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** Puts one value set on the page: `u_voice` for a shader look, the CSS hooks for a look that reads them, and the mood
 *  label for both. The style writes are quantised and held to 30 a second. */
function show(v: Four, mood: MoodLabel, now: number) {
  const html = document.documentElement;
  setVoice(v);
  if (mood !== label) { label = mood; if (mood) html.dataset.ragMood = mood; else delete html.dataset.ragMood; }
  if (!CSS_LOOKS.has(html.dataset.design ?? "")) { clearCss(); return; }
  const out = (Math.round(v[0] * 50) / 50).toFixed(2), m = (Math.round((v[1] - v[2]) * 20) / 20).toFixed(2);
  if (out === "0.00" && m === "0.00") { clearCss(); return; } // rest is the stylesheet's default, never held back
  if ((out === cssOut && m === cssMood) || now - cssAt < CSS_MIN_MS) return;
  if (!cssOut) html.dataset.ragLive = ""; // first write since rest: the look's voice styling switches on
  cssOut = out; cssMood = m; cssAt = now;
  html.style.setProperty("--rag-out", out);
  html.style.setProperty("--rag-mood", m);
}

/** Removes the CSS hooks and their marker (the stylesheet's zero defaults take over). */
function clearCss() {
  if (!cssOut) return;
  cssOut = cssMood = "";
  delete document.documentElement.dataset.ragLive;
  document.documentElement.style.removeProperty("--rag-out");
  document.documentElement.style.removeProperty("--rag-mood");
}

/** Back to rest at once: silence for the shader, the hooks and the label off the page, every value zero. */
function rest() {
  clearTimeout(ending); ending = undefined;
  level = excite = think = pulse = 0; shown = [0, 0, 0, 0]; active = false; lastAt = 0; hold = moodHold();
  setVoice(null);
  clearCss();
  if (label) { label = ""; delete document.documentElement.dataset.ragMood; }
}

/** One frame of voice mode: `out` is RAG's raw output level (0..1), `phase` the voice phase. Call it from the frame
 *  loop that already runs while voice mode is on; it starts no loop of its own. */
export function pulseTick(out: number, phase: Phase) {
  if (!livingOn()) return;
  if (calm()) { if (active || label) rest(); return; }
  clearTimeout(ending); ending = undefined; // voice came back mid-fade
  const now = performance.now(), dt = lastAt ? now - lastAt : 16;
  lastAt = now;
  const words = liveSaid();
  if (words !== said) { said = words; saidAt = now; }
  const mood = moodOf(now - saidAt < FRESH_MS ? said : "", phase, now - toolAt < TOOL_MS);
  excite = follow(excite, mood.excite, dt, MOOD_MS);
  think = follow(think, mood.think, dt, MOOD_MS);
  const felt = { excite, think }, to = shapeLevel(out, felt);
  level = follow(level, to, dt, to > level ? attackMs(felt) : RELEASE_MS);
  pulse = follow(pulse, 0, dt, PULSE_MS);
  const want: Four = [level, excite, think, pulse];
  shown = shown.map((v, i) => { const n = slew(v, want[i], dt); return n < REST && want[i] < REST ? 0 : n; }) as Four;
  hold = holdMood(hold, moodLabel(felt), now);
  active = shown.some((v) => v > 0);
  show(shown, hold.label, now);
}

/** Voice mode ended: everything eases to zero over 600 ms (a short, bounded run of timer steps, not a frame loop),
 *  then the uniform and the hooks are cleared. A new pulseTick() cancels the fade. */
export function pulseEnd() {
  if (!active && !label) return;
  const from = shown, t0 = performance.now();
  const step = () => {
    const now = performance.now(), k = Math.max(0, 1 - (now - t0) / END_MS);
    if (k <= 0 || calm()) { rest(); return; }
    shown = from.map((v) => v * k) as Four;
    show(shown, k > 0.5 ? hold.label : "", now);
    ending = setTimeout(step, CSS_MIN_MS);
  };
  clearTimeout(ending);
  step();
}

/** Notes one voice tool call's result and hands it back unchanged: a call that worked lifts excitement for a moment,
 *  and working a toy or switching the look fires a pulse (`u_voice.w`). */
export function pulseTool(name: string, result: string): string {
  // a result landing after voice mode ended must not carry its pulse into the next session
  if (livingOn() && liveActive() && toolWorked(result)) {
    toolAt = performance.now();
    if (firesPulse(name)) pulse = 1;
  }
  return result;
}

import { STYLES, clampRate, paceOf, pickStyle, pickVoice, type StyleId } from "./voice.ts";

/** Changing voice-mode settings mid-session. GPT-Live fixes the voice at startup, but a session-wide
 *  `session.instructions.append` can restate the style and pace; so a style or speed change becomes one appended
 *  instruction, and a voice change becomes a quick reconnect. Pure: no DOM, no timers, so it tests under plain node. */

/** What a session speaks with: the voice, the style id, the slider rate and the pace phrase that rate implies. */
export type LiveTune = { voice: string; style: StyleId; rate: number; pace: string };
/** What to do about a settings change: nothing, append a style/pace instruction, or reconnect with a new voice. */
export type LiveChange = { t: "none" } | { t: "append"; text: string } | { t: "swap" };

export const TUNE_MS = 400;        // style taps and the speed slider settle this long before anything is sent
export const SWAP_MS = 800;        // several quick voice taps coalesce into one reconnect
export const QUIET_MS = 400;       // wait for the agent to be quiet this long before changing anything...
export const QUIET_MAX_MS = 3000;  // ...but go ahead after this, so a long answer can't block the change

/** Normalises the visitor's picks (allow-listed, clamped) into a tune. */
export function tuneOf(p: { voice: unknown; style: unknown; rate: unknown }): LiveTune {
  const rate = clampRate(p.rate);
  return { voice: pickVoice(p.voice), style: pickStyle(p.style), rate, pace: paceOf(rate) };
}

/** The session-wide instruction that restates the style and pace; mirrors the VOICE line of liveInstructions. */
export function appendText(style: StyleId, pace: string): string {
  return `VOICE UPDATE (the visitor changed their settings; this replaces the earlier VOICE line): ${STYLES[style]} Speak at ${pace}. Don't comment on the change, just carry on.`;
}

/** Decides what a change from `cur` to `next` needs. A new voice wins (the new session starts with the new style and
 *  pace too); speed only counts when it crosses into another pace phrase, so dragging the slider sends at most one line. */
export function liveChange(cur: LiveTune, next: LiveTune): LiveChange {
  if (cur.voice !== next.voice) return { t: "swap" };
  if (cur.style !== next.style || cur.pace !== next.pace) return { t: "append", text: appendText(next.style, next.pace) };
  return { t: "none" };
}

/** How long to let a change settle before acting: longer for a voice, since each reconnect is a new session. */
export const settleMs = (cur: LiveTune, next: LiveTune): number => (cur.voice !== next.voice ? SWAP_MS : TUNE_MS);

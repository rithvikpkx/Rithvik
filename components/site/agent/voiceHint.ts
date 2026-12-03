import { useSyncExternalStore } from "react";

/** Whether the voice-mode invite is still worth showing, as a tiny module-level store (like ./speech): "fresh" until the
 *  visitor dismisses the invite or has used voice mode once, remembered per browser. Fresh means the dock shows the
 *  invite card and the voice button pulses; after that only the quiet button stays. */

const DISMISSED = "rithvik-voice-invite-off";
const USED = "rithvik-voice-used";
/** Window event that starts voice mode (Voice.tsx listens). Dispatched synchronously from a click, it keeps that click's
 *  user activation, which the mic prompt and audio playback need. */
export const VOICE_START = "rag:voice-start";

const subs = new Set<() => void>();
let fresh: boolean | null = null;

/** Reads the two flags once, on first client use (storage can throw in private windows: then the invite shows). */
function read(): boolean {
  if (fresh === null) {
    try { fresh = !localStorage.getItem(DISMISSED) && !localStorage.getItem(USED); } catch { fresh = true; }
  }
  return fresh;
}

/** Records one of the two flags and retires the invite for this browser. */
function retire(key: string) {
  try { localStorage.setItem(key, "1"); } catch { /* remembered for this page only */ }
  if (fresh !== false) { fresh = false; subs.forEach((f) => f()); }
}

/** The visitor closed the invite. */
export const dismissVoiceInvite = () => retire(DISMISSED);
/** Voice mode connected once: the visitor has found it. */
export const markVoiceUsed = () => retire(USED);
/** Starts voice mode from outside the voice controls; call inside a click handler. */
export const startVoiceMode = () => window.dispatchEvent(new Event(VOICE_START));

/** True while the invite should show (and the voice button pulse). False on the server, so nothing flashes in and out. */
export function useVoiceFresh(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, read, () => false);
}

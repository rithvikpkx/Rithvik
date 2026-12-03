/** Voice mode's quiet-stretch clock: a session that nobody talks in ends itself (it is billed by the minute), with a
 *  warning shortly before. "Nobody" means both sides: the clock is held at zero while RAG is audible or a narration
 *  (tour, code walk, whiteboard) is running, and it restarts from the moment RAG goes quiet. Only the visitor's
 *  transcribed words and RAG's own output count as talking; room noise on the mic never does, so a noisy room can't
 *  hold a session open. Pure (no "@/" imports) so node:test can load it. */

/** How long a quiet stretch may last before voice mode ends itself. */
export const IDLE_MS = 2 * 60_000;
/** How long before that end the stage warns (and offers "Keep going"). */
export const WARN_IDLE_MS = 20_000;
/** How often the page samples the clock (ms): fine enough that the warning clears within a beat of RAG talking. */
export const IDLE_TICK_MS = 250;

export type IdleVerdict = "ok" | "warn" | "end";

/** One sample of the clock. `quietSince` is when the current quiet stretch began; `busy` is true while RAG is audible
 *  or narrating, which holds the stretch at zero. Returns the stretch's (possibly reset) start and what to do now. */
export function idleTick(quietSince: number, now: number, busy: boolean): { quietSince: number; verdict: IdleVerdict } {
  const since = busy ? now : quietSince;
  const quiet = now - since;
  return { quietSince: since, verdict: quiet >= IDLE_MS ? "end" : quiet >= IDLE_MS - WARN_IDLE_MS ? "warn" : "ok" };
}

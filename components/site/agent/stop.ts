/** "Stop" for everything RAG is doing on the page: whatever runs or waits its turn registers here, and one call ends it
 *  all (the visitor said or typed stop). A narration can also be held ("pause"), to be picked up again. */

export type StopKind = "stop" | "pause";
/** Ends one thing; true when there was something to end. */
type Stopper = () => boolean;
const stoppers = new Set<Stopper>(), narrations = new Set<(kind: StopKind) => void>();
const add = <T,>(set: Set<T>, f: T) => { set.add(f); return () => { set.delete(f); }; };

/** Registers something that can be ended; returns the unregister. */
export const onStop = (f: Stopper) => add(stoppers, f);
/** Registers a running narration, which "pause" only holds; returns the unregister. */
export const onHold = (f: (kind: StopKind) => void) => add(narrations, f);

let era = 0;
/** Changes with every stop: work that waited compares it to the one it started in, and drops itself. */
export const stopEra = () => era;

/** Stops it all, or with "pause" just holds the running narration. Null when nothing was going on. */
export function stopAll(kind: StopKind = "stop"): "stopped" | "held" | null {
  if (kind === "pause" && narrations.size) { narrations.forEach((f) => f(kind)); return "held"; }
  era++;
  const told = narrations.size > 0;
  [...narrations].forEach((f) => f("stop"));
  return [...stoppers].map((f) => f()).some(Boolean) || told ? "stopped" : null;
}

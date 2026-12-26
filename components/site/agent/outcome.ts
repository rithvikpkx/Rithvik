import { windowEl } from "../windows/stack";

/** What really happened on the page. A screen action reports back only after the page shows its effect, so RAG never
 *  says "done" about something the visitor can't see. Replies follow the tools' convention: "Rejected: …" means no. */

/** One look at the page: true once the effect shows, a reason when it can't happen, false while it hasn't yet. */
export type Check = () => boolean | string;

const SHOW_MS = 4000; // a window's chunk may still have to load

/** Polls `check` until it settles or `ms` pass. Resolves "" when the effect showed, else why not. Timers, not frames:
 *  a hidden tab has no frames. */
export async function settled(check: Check, ms = SHOW_MS): Promise<string> {
  for (const end = performance.now() + ms; ;) {
    const r = check();
    if (r === true) return "";
    if (typeof r === "string") return r;
    if (performance.now() >= end) return "nothing changed on the page";
    await new Promise((f) => setTimeout(f, 50));
  }
}

/** Whether a floating window (or the chat panel) is open, read from the page itself. */
export const windowOpen = (name: string): boolean => { const w = windowEl(name); return !!w && w.dataset.open !== "false"; };

/** The refusal inside a "Rejected: …" reply, or "" when it isn't one. */
export const refusal = (r: string): string => (r.startsWith("Rejected") ? r.replace(/^Rejected:\s*/, "") : "");

/** The voice model's reply for an action that was checked: `did` is its label ("Open resume"). */
export const outcomeReply = (did: string, why: string): string =>
  why ? `Rejected: "${did}" did not happen (${why}). Tell the visitor plainly; never say it worked.`
    : `Done, and checked on the visitor's page: ${did}. Say so in a few words; never mention a button.`;

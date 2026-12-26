/** Spots RAG saying it is acting on the page ("I'll switch it now", "I've opened the resume") when nothing ran. GPT-Live
 *  can talk about an action without ever handing it to the backend, and nothing in its events says so: the page compares
 *  the words with the tool calls it saw. Pure (no "@/" imports) so node:test can load it. */

const STEM = "(?:switch|chang|open|clos|show|scroll|jump|pull(?:ing)? up|bring|mov|resiz|play|paus|turn|draw|draft|put|fix|undo|redo)";
const PAST = "(?:switched|changed|opened|closed|scrolled|jumped|pulled up|brought|moved|resized|paused|turned|drawn|drafted|put|fixed|undone|undid)";
const FILL = "(?:just |now |quickly |go ahead and )*";
const WILL = new RegExp(`\\b(?:i['’]ll|i will|i['’]m going to|i['’]m|let me|let['’]s)\\s+${FILL}(?:${STEM}\\w*|take you)\\b`, "i");
const DOING = /^(?:(?:okay|ok|sure|alright|great|absolutely|got it|yes|yep)[,.! ]+)*(?:on it\b|(?:switching|changing|opening|closing|scrolling|jumping|pulling up|bringing|moving|playing|pausing|turning|drafting|drawing|fixing|undoing)\b)/i;
const DID = new RegExp(`\\b(?:i['’]ve|i have|i)\\s+${FILL}${PAST}\\b`, "i");
/** Offers and conditions are not promises ("I'll open it if you like"). */
const MAYBE = /\?\s*$|\bif you\b|\bif that\b|\bwant me\b/i;

export type Claim = "promise" | "done";

/** RAG answered a request to do something with words alone ("Sure, I'll set that right up"): whatever it said, unless it
 *  asked something back or refused, the visitor now expects it to happen. */
export function claimAfterCommand(text: string, settled = false): Claim | null {
  const t = text.trim();
  if (!t || (!settled && !/[.!?]["'”’]?$/.test(t)) || /\?["'”’]?\s*$/.test(t) || /\b(?:can['’]?t|cannot|unable|sorry|not able|isn['’]t|only rithvik)\b/i.test(t)) return null;
  return "promise";
}

/** What the words claim about the page: something about to happen, something already done, or nothing. A last sentence
 *  still being spoken (no full stop yet) counts only once `settled`, since it may turn out to be a question. */
export function claimOf(text: string, settled = false): Claim | null {
  const parts = text.trim().split(/(?<=[.!?])\s+/).filter((s) => s && (settled || /[.!?]["'”’]?$/.test(s)) && !MAYBE.test(s));
  if (parts.some((s) => WILL.test(s) || DOING.test(s))) return "promise";
  return parts.some((s) => DID.test(s)) ? "done" : null;
}

/** How long after the claim an action may still start. */
export const GRACE_MS = 2000;
/** A tool that ran this shortly before the request still counts (the visitor's words arrive in pieces)... */
const NEAR_MS = 4000;
/** ...and "I've opened it" may refer to an action from this far back. */
const RECENT_MS = 30_000;

/** Whether RAG claimed an action that never started: `claimAt` is when the claim was heard, `askAt` when the visitor's
 *  request began, `toolAt` when a tool last ran (-Infinity for never). All in one clock's ms. */
export function brokenPromise(claim: Claim | null, t: { now: number; claimAt: number; askAt: number; toolAt: number }): boolean {
  if (!claim || t.now - t.claimAt < GRACE_MS || t.toolAt >= t.askAt - NEAR_MS) return false;
  return claim === "promise" || t.now - t.toolAt > RECENT_MS;
}

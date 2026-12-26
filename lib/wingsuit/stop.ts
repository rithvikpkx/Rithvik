/** Hears "stop" in what a visitor says or types while RAG works the page. It must be quick and never wrong about the
 *  opposite ("don't stop", "keep going until I say stop") or about things with their own stop ("pause the record").
 *  Pure so node:test can load it. */

/** Words around a request that carry no request of their own. */
const FILLER = /^(?:(?:hey|hi|ok|okay|so|now|and|then|uh+|um+|oh|no|yeah|yes|rag|please|just|actually|alright|all right|great|cool|thanks|thank you|you can|you could|you should|can you|could you|would you|will you|i want you to|i said|let's|lets|go ahead and|it's fine|that's fine|that's enough of that|for now|right there|right now)(?=$|[\s,]))[\s,]*/;
const HALT = /^(stop|cancel|quit|halt|freeze|enough|that's enough|never ?mind|pause|hold on|hold it|hold up)\b/;
/** "Stop" that is not one: told not to, a condition, or a question about stopping. */
const NOT = /\b(?:don't|dont|do not|never|without|until|till|unless|if|when|whenever|before|how|why|what|which|who|where)\b[^,.;!?]*\b(?:stop|cancel|quit|halt|pause)/;
/** Things a visitor stops by name; that is a request like any other, not "stop what you are doing". */
const THING = /\b(?:records?|music|songs?|tracks?|deck|player|playing|audio|sound|games?|comment\w*|remark\w*|suggest\w*|meeting|call|email|draft|animations?|logos?)\b/;

const clauses = (s: string) => s.toLowerCase().replace(/[’]/g, "'").split(/[,.;!?\n]+|\s+(?:and|then|uh+|um+|but)\s+/).map((c) => {
  let t = c.replace(/\s+/g, " ").trim();
  for (let p = ""; p !== t;) { p = t; t = t.replace(FILLER, ""); }
  return t;
}).filter(Boolean);
const halts = (c: string) => (!NOT.test(c) && !THING.test(c) ? c.match(HALT) : null);

/** Whether `text` tells RAG to stop ("pause": hold a tour where it is), or null. */
export function stopIn(text: string): "stop" | "pause" | null {
  if (NOT.test(text.toLowerCase().replace(/[’]/g, "'"))) return null;
  const found = clauses(text).map(halts).filter((m) => m !== null);
  return found.length ? (found.every((m) => /^(?:pause|hold)/.test(m[1])) ? "pause" : "stop") : null;
}

/** What `text` asks for besides stopping, "" for nothing: "stop, go to the resume", "just pause on Cloud Chamber". */
export const besidesStop = (text: string): string =>
  clauses(text).filter((c) => !halts(c) || /^\w+ (?:on|at|with) (?!that\b|this\b|it\b|here\b|there\b)\w/.test(c)).join(", ");

/** RAG's own voice agreeing to stop ("Sure, pausing."), once the sentence is out. A bare "stop" said over a walk's line is sometimes
 *  answered but never transcribed, so this is the only sign of it. */
export function agreedToStop(spoken: string): "stop" | "pause" | null {
  const m = /(?:^|[.!?,-]\s*)(?:(?:sure(?: thing)?|okay|ok|got it|all ?right|of course|no problem|yes|yep)[,.!]?\s+)?(?:(?:i'll|i'm|i've)\s+)?(stopping|stopped|pausing|paused|stop there|pause there|stop here|pause here)\b[^.!?]{0,12}[.!?]\s*$/i.exec(spoken.replace(/’/g, "'"));
  return m ? (/^paus/i.test(m[1]) ? "pause" : "stop") : null;
}

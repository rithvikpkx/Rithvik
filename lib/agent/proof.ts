/** Which lines of the resume and the page an answer rests on. Pure word matching, no model: a line counts only when one
 *  sentence of the answer shares several telling words with it, so a line RAG can't show is left out, never guessed. */

/** At most this many lines are shown for one answer. */
export const MAX_PROOF = 3;
const MIN_SHARED = 3;    // fewer words in common is chance
const MIN_SHARE = 0.3;   // of the line's (or the sentence's) weight that the two have in common
const MIN_NEW = 0.18;    // of the sentence's weight a further line must add to what is already shown

const STOP = new Set(("a an and are as at be been being both but by can currently did do does for from had has have he her him his how i if in include including into is it its like " +
  "me more most my of on or our she so such than that the their them then there these they this those through to up us use used using was we were what when where which " +
  "while who whose why will with work worked working you your also across via rithvik praveen kumar").split(" "));
/** "rebuilding", "rebuilt" and "rebuild" should meet; exact grammar doesn't matter, only that both sides agree. */
const stem = (w: string): string => (/[a-z]{5}/.test(w) ? w.replace(/built$/, "build").replace(/(?:ing|ed|es|s)$/, "").replace(/e$/, "") : w === "built" ? "build" : w);
/** The telling words of a text. "C++" and "C#" stay whole. */
export function words(text: string): Set<string> {
  const all = text.normalize("NFKD").toLowerCase().match(/[a-z0-9]+(?:\+\+|#)?/g) ?? [];
  return new Set(all.filter((w) => w.length > 1 && !STOP.has(w)).map(stem));
}
/** The sentences of an answer that state something: no questions back, and nothing said not to be so. */
export function claims(answer: string): string[] {
  return answer.replace(/\s*\[\d{1,2}\]|[*_`]+/g, "").split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim()).filter((s) => s && !s.endsWith("?") && !/\b(?:not|no|never|cannot|without)\b|n[’']t\b/i.test(s));
}

/** The lines (their indexes, best first) that say what `answer` says. `favour` weighs a line up or down: what is
 *  already on screen beats the same fact somewhere else. */
export function findProof(answer: string, lines: readonly string[], favour: (i: number) => number = () => 1): number[] {
  const has = lines.map(words), df = new Map<string, number>();
  for (const l of has) for (const w of l) df.set(w, (df.get(w) ?? 0) + 1);
  const weigh = (ws: Iterable<string>) => { let n = 0; for (const w of ws) n += Math.log(1 + lines.length / (df.get(w) ?? 1)); return n; };
  const said = claims(answer).map((s) => { const all = words(s); return { all, total: weigh(all), open: new Set(all) }; });
  const out: number[] = [];
  while (out.length < MAX_PROOF) {
    let best: { i: number; score: number; s: (typeof said)[number] } | null = null;
    for (const s of said) has.forEach((l, i) => {
      if (out.includes(i)) return;
      const shared = [...s.all].filter((w) => l.has(w)), w = weigh(shared);
      if (shared.length < MIN_SHARED || w < MIN_SHARE * Math.min(weigh(l), s.total)) return;
      const fresh = weigh(shared.filter((x) => s.open.has(x))), score = fresh * favour(i);
      if (fresh >= MIN_NEW * s.total && score > (best?.score ?? 0)) best = { i, score, s };
    });
    if (!best) break;
    const { i } = best as { i: number };
    out.push(i);
    for (const s of said) for (const w of has[i]) s.open.delete(w); // another line must add something of its own
  }
  return out;
}

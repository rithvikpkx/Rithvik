/**
 * Derives the external links offered as buttons under an answer (GitHub, a
 * demo, an employer's site). They are the only actions that stay buttons:
 * anything on the page itself Wingsuit does when asked.
 *
 * Entirely deterministic. `match_primary` already returns `source_table`,
 * `source_id`, `metadata` and `similarity`, which is enough to know which
 * record the answer drew on — so "which link?" is
 * answered by retrieval, before any model is involved. No tool calling, no
 * extra API call, no hallucination surface.
 *
 * SECURITY: the model never supplies a URL. Actions name a record; the caller
 * passes in URLs read from the database, and `safeUrl()` drops anything that
 * isn't a plain http(s) address. A model-authored URL rendered as a clickable
 * button would be a phishing vector, and secondary documents are a
 * prompt-injection surface.
 *
 * Pure and dependency-free so it unit-tests with node:test.
 */

export type ChatAction = { type: "open_link"; label: string; url: string };

/** A retrieved primary chunk, narrowed to the fields actions need.
 *  All optional: this is RPC data, and a missing column should degrade to
 *  "no actions" rather than throw. */
export interface PrimaryChunkMeta {
  source_table?: string;
  source_id?: string;
  metadata?: Record<string, unknown> | null;
  similarity?: number;
}

/** URLs the site itself knows about, keyed by record. Built server-side from
 *  the database — never from model output. */
export interface ActionLinkSources {
  /** project slug -> its `links` object (github, demo, …) */
  projectLinks: Record<string, Record<string, string>>;
  /** experience slug -> org_url */
  experienceUrls: Record<string, string>;
  /** school name -> school_url */
  educationUrls: Record<string, string>;
}

/**
 * Below this cosine similarity the top chunk isn't a confident enough match to
 * hang a button off. A button pointing somewhere unhelpful is worse than no
 * button — the same reasoning as the suggestion gates.
 *
 * CRITICAL: this must be measured against an embedding of the BARE QUESTION,
 * never the question+HyDE embedding the answer retrieval uses. Measured on the
 * live corpus:
 *
 *            bare question        question + HyDE
 *   on-topic   0.619 – 0.789        0.661 – 0.876
 *   off-topic  0.099 – 0.191        0.354 – 0.732   <- overlaps
 *
 * HyDE writes a Rithvik-flavoured hypothetical even for "who won the world
 * cup?", which drags the embedding into the corpus — that question scores 0.732
 * with HyDE, higher than a real question about a project. Great for recall,
 * useless as a relevance signal. On the bare question the two bands are cleanly
 * separated and 0.45 sits comfortably between them.
 */
export const ACTION_SIMILARITY_FLOOR = 0.45;

/** Phrases the bot uses when it declines or redirects. If the answer is one of
 *  these, there is nothing to point at, so no actions are offered. */
export const DECLINE_MARKERS = [
  "i don't have that specific detail",
  "i'm here specifically to answer questions about rithvik",
  "i'm only set up to discuss rithvik",
];

/** True when the answer was a refusal or an off-topic redirect. */
export function isDeclineAnswer(answer: string): boolean {
  const a = answer.toLowerCase();
  return DECLINE_MARKERS.some((m) => a.includes(m));
}

/** At most this many buttons, so the action row can't crowd out the chips. */
export const MAX_ACTIONS = 2;

/** Nice labels for the link keys projects actually use. */
const LINK_LABELS: Record<string, string> = {
  github: "View on GitHub",
  demo: "Watch the demo",
  site: "Visit the site",
  live: "Visit the site",
  paper: "Read the paper",
};

/** Accepts only plain web links (or the `protocols` the caller opts into, e.g. mailto: for
 *  chat markdown). Blocks javascript:, data: and any malformed value that might have reached the DB.
 *
 *  Returns the CANONICAL form, not the input: `new URL().toString()` normalises
 *  (notably adding a trailing slash to a bare origin), which is deliberate —
 *  canonicalising also neutralises obfuscated spellings of a host. */
export function safeUrl(raw: unknown, protocols: string[] = ["http:", "https:"]): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (!protocols.includes(u.protocol)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * Builds the action list for a turn from the retrieved chunks.
 *
 * Only the single best-matching chunk is considered: actions should reinforce
 * what the answer was actually about, and mixing sources produces buttons that
 * feel arbitrary.
 */
export function deriveActions(chunks: PrimaryChunkMeta[], links: ActionLinkSources, relevanceScore: number): ChatAction[] {
  // Two different signals, on purpose:
  //  - `relevanceScore` (bare-question retrieval) decides WHETHER to offer. It is
  //    the only one that separates on-topic from off-topic.
  //  - `chunks` (the same HyDE retrieval the answer used) decides WHAT to point
  //    at, so the link matches what the answer actually talked about.
  const top = chunks[0];
  if (!top || relevanceScore < ACTION_SIMILARITY_FLOOR) return [];
  const meta = top.metadata ?? {}, slug = str(meta.slug), school = str(meta.school);
  const found: [label: string, url: unknown][] =
    top.source_table === "projects" && slug ? Object.entries(links.projectLinks[slug] ?? {}).map(([k, v]) => [LINK_LABELS[k] ?? `Open ${k}`, v])
    : top.source_table === "experience" && slug ? [[`Visit ${str(meta.org) ?? "site"}`, links.experienceUrls[slug]]]
    : top.source_table === "education" && school ? [[`Visit ${school}`, links.educationUrls[school]]]
    : [];
  return found.flatMap(([label, raw]): ChatAction[] => {
    const url = safeUrl(raw);
    return url ? [{ type: "open_link", label, url }] : [];
  }).slice(0, MAX_ACTIONS);
}

/** Client-side guard: the panel trusts the payload no more than the server
 *  trusts the model. Mirrors normalizeSuggestions. */
export function normalizeActions(raw: unknown): ChatAction[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { type, label } = item as { type?: unknown; label?: unknown };
    const l = str(label);
    if (!l) continue;
    const url = type === "open_link" ? safeUrl((item as { url?: unknown }).url) : null;
    if (url) out.push({ type: "open_link", label: l, url });
    if (out.length === MAX_ACTIONS) break;
  }
  return out;
}

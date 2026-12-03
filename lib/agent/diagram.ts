/** The Whiteboard's diagrams (draw_diagram): RAG sketches one of Rithvik's projects or roles, this site, or itself on
 *  the Play window's Artboard. The model hands over only a small labelled graph (no coordinates, colours, sizes or free
 *  text); the page lays it out and draws it. parseDiagram is the gate, used by the server and again by the page: it
 *  rebuilds every field with clean() and enforces the size caps. groundDiagram is the scope lock: every label must come
 *  from what is published about the subject (diagram-vocab.ts builds that vocabulary), so the board can't be used to
 *  draw anything else. Pure (no "@/" imports) so node:test can load it. */
import { clean } from "./artifacts.ts";

export const NODE_KINDS = ["client", "service", "model", "data", "external"] as const;
export const EDGE_LABELS = ["calls", "reads", "writes", "sends", "streams", "stores", "embeds", "queries", "renders", "trains", "uses", "returns"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export type EdgeLabel = (typeof EDGE_LABELS)[number];

/** Size caps (also stated in the tool definition). */
export const MIN_BOXES = 3;
export const MAX_BOXES = 12;
export const MAX_ARROWS = 16;
export const MAX_LABEL = 28;
export const MAX_LABEL_WORDS = 4;
export const MAX_TITLE = 48;
export const MAX_SAY = 160;
/** Grounding thresholds: words outside the subject's vocabulary (and the generic list) allowed per diagram and per
 *  label, and the share of boxes that must name something specific to the subject. Tune from the [diagram] log. */
export const MAX_UNKNOWN = 3;
export const MAX_UNKNOWN_PER_LABEL = 1;
export const MIN_SPECIFIC = 0.5;

const ID = /^[a-z0-9_-]{1,24}$/;
/** The shape of a subject when the caller has no list to check against (the page re-parsing a server-built spec). */
const SUBJECT = /^(?:(?:project|experience)-[a-z0-9-]{1,80}|site|rag)$/;

/** `sub` is a second line under the label: only server-authored diagrams (X-ray's numbers) carry one. */
export type DiagramNode = { id: string; label: string; kind?: NodeKind; say?: string; sub?: string };
export type DiagramEdge = { from: string; to: string; label?: EdgeLabel };
export type Diagram = { subject: string; title: string; nodes: DiagramNode[]; edges: DiagramEdge[] };
export type ParsedDiagram = { ok: true; spec: Diagram } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const fail = (error: string): ParsedDiagram => ({ ok: false, error });
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  typeof v === "string" && (list as readonly string[]).includes(v.trim().toLowerCase()) ? (v.trim().toLowerCase() as T) : undefined;

/** Cuts text to `max` characters at a word boundary (a spoken line or a title never ends mid-word). */
function cutWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1).replace(/\s+\S*$/, "");
  return (cut || s.slice(0, max)).trim();
}

/** Validates and rebuilds a diagram from untrusted input (an object or its JSON). `subjects` is this turn's allowed
 *  list; without one (the page re-parsing the server's spec) only the subject's shape is checked. Unknown keys are
 *  dropped, unknown kinds and edge labels too, duplicate arrows collapse; anything else wrong is an error worded for the
 *  model to fix. */
export function parseDiagram(input: unknown, subjects?: readonly string[]): ParsedDiagram {
  let raw = input;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return fail("Arguments must be a JSON object."); } }
  if (!isObj(raw)) return fail("Arguments must be an object with subject, title, nodes and edges.");
  const subject = typeof raw.subject === "string" ? raw.subject.trim().toLowerCase() : "";
  if (subjects ? !subjects.includes(subject) : !SUBJECT.test(subject)) return fail("subject must be one of the listed subjects: one of Rithvik's projects or roles, site, or rag.");
  const title = cutWords(clean(raw.title, 200), MAX_TITLE);
  if (!title) return fail("title is required (a few words).");
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  if (rawNodes.length < MIN_BOXES || rawNodes.length > MAX_BOXES) return fail(`Use ${MIN_BOXES} to ${MAX_BOXES} boxes.`);
  const nodes: DiagramNode[] = [];
  for (const n of rawNodes) {
    if (!isObj(n)) return fail("Each node must be an object with id and label.");
    const id = typeof n.id === "string" ? n.id.trim().toLowerCase() : "";
    if (!ID.test(id)) return fail(`Node ids must be 1-24 lowercase letters, digits, - or _ ("${clean(n.id, 30)}" isn't).`);
    if (nodes.some((x) => x.id === id)) return fail(`Node id "${id}" is used twice.`);
    const label = clean(n.label, 200);
    if (!label) return fail(`Node "${id}" needs a label.`);
    if (label.length > MAX_LABEL || label.split(" ").length > MAX_LABEL_WORDS) return fail(`Label "${label.slice(0, 40)}" is too long: at most ${MAX_LABEL} characters and ${MAX_LABEL_WORDS} words.`);
    const kind = oneOf(NODE_KINDS, n.kind);
    const say = cutWords(clean(n.say, 400), MAX_SAY);
    nodes.push({ id, label, ...(kind ? { kind } : {}), ...(say ? { say } : {}) });
  }
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
  if (rawEdges.length > MAX_ARROWS) return fail(`Use at most ${MAX_ARROWS} arrows.`);
  const edges: DiagramEdge[] = [];
  for (const e of rawEdges) {
    if (!isObj(e)) return fail("Each edge must be an object with from and to.");
    const from = typeof e.from === "string" ? e.from.trim().toLowerCase() : "", to = typeof e.to === "string" ? e.to.trim().toLowerCase() : "";
    if (!nodes.some((n) => n.id === from) || !nodes.some((n) => n.id === to)) return fail(`Edge ${clean(from, 30)} -> ${clean(to, 30)} must join two node ids.`);
    if (from === to) return fail(`Edge ${from} -> ${to} points at itself.`);
    if (edges.some((x) => x.from === from && x.to === to)) continue; // a repeat adds nothing to the picture
    const label = oneOf(EDGE_LABELS, e.label);
    edges.push({ from, to, ...(label ? { label } : {}) });
  }
  return { ok: true, spec: { subject, title, nodes, edges } };
}

/** Words that carry no meaning in a label: they are neither unknown nor subject-specific. */
const STOP = new Set(["a", "an", "the", "of", "and", "or", "to", "for", "in", "on", "with", "by", "from", "via", "as", "at", "into", "its",
  "it", "this", "that", "how", "work", "his", "my", "your", "our", "is", "are", "be", "rithvik", "s", "v", "x"]);

/** Architecture words any honest sketch may use; they never make a box specific to its subject. */
export const GENERIC_WORDS = ["browser", "client", "server", "api", "database", "db", "cache", "queue", "model", "storage", "auth", "sensor",
  "user", "frontend", "backend", "service", "worker", "gateway", "endpoint", "request", "response", "store", "index", "search", "stream",
  "pipeline", "data", "input", "output", "ui", "app", "web", "mobile", "device", "cloud", "function", "job", "webhook", "event", "log",
  "config", "file", "upload", "network", "layer", "module", "engine", "proxy", "router", "page", "component", "state", "session", "admin",
  "dashboard", "email", "message", "training", "inference", "dataset", "hardware", "screen", "result"];

/** Light stemming so "embeddings", "embedded" and "embed" meet, and "caches" meets "cache": plurals, -ing, -ed, a doubled
 *  final consonant, then a final e. Applied to both labels and vocabulary, so only consistency matters. */
export function stem(t: string): string {
  if (t.length <= 3 || /\d/.test(t)) return t;
  let w = t;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(?:ss|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 5 && w.endsWith("ed")) w = w.slice(0, -2);
  if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(?:ll|ss|zz)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

/** A text's tokens: camelCase split, lowercased, split on non-alphanumerics, stemmed. */
export function tokens(text: string): string[] {
  return text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);
}

/** The meaningful tokens of a label: stop words and bare numbers carry nothing either way. */
const meaningful = (text: string) => tokens(text).filter((t) => !STOP.has(t) && !/^\d+$/.test(t));
const GENERIC: ReadonlySet<string> = new Set(GENERIC_WORDS.flatMap(tokens));

/** A vocabulary from texts: their meaningful tokens. */
export function vocabWords(texts: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const w of meaningful(t)) out.add(w);
  return out;
}

/** groundDiagram's verdict. `unknown` lists the distinct tokens outside the vocabulary (for the log); `bad` the labels
 *  to name back to the model; `specific` how many boxes name something specific to the subject. */
export type Grounding = { ok: boolean; unknown: string[]; bad: string[]; specific: number; boxes: number };

/** Checks every label (and the title) against the subject's vocabulary plus the generic words. Passes only when no label
 *  has more than MAX_UNKNOWN_PER_LABEL unknown tokens, the whole diagram has at most MAX_UNKNOWN distinct ones, and at
 *  least MIN_SPECIFIC of the boxes carry a subject-specific word. "Draw Netflix's architecture" fails the first two; a
 *  generic client-server-database sketch fails the third. */
export function groundDiagram(spec: Diagram, vocab: ReadonlySet<string>): Grounding {
  const unknown = new Set<string>(), flagged: string[] = [], plain: string[] = [];
  let specific = 0, crowded = false;
  const labels = [{ text: spec.title, box: false }, ...spec.nodes.map((n) => ({ text: n.label, box: true }))];
  for (const { text, box } of labels) {
    const toks = meaningful(text);
    const out = toks.filter((t) => !vocab.has(t) && !GENERIC.has(t));
    out.forEach((t) => unknown.add(t));
    if (out.length) flagged.push(text);
    if (out.length > MAX_UNKNOWN_PER_LABEL) crowded = true;
    if (box) { if (toks.some((t) => vocab.has(t) && !GENERIC.has(t))) specific++; else plain.push(text); }
  }
  const foreign = crowded || unknown.size > MAX_UNKNOWN;
  const ok = !foreign && specific >= MIN_SPECIFIC * spec.nodes.length;
  // name what to fix: the labels with unknown words, or (when it is only too generic) the boxes that say nothing specific
  return { ok, unknown: [...unknown], bad: ok ? [] : foreign ? flagged : plain, specific, boxes: spec.nodes.length };
}

/** The reply the model gets when a sketch isn't grounded in `name` (the subject's display name). */
export const groundingRefusal = (name: string, bad: readonly string[]) =>
  `Rejected: the whiteboard only draws Rithvik's projects, this site and his work. These labels are not in what is published about ${name}: ${bad.slice(0, 6).join(", ")}. Redraw with parts named in the Profile or the code you read, or explain in words.`;
/** The reply when this conversation's whiteboard budget is spent. */
export const WHITEBOARD_LIMIT = "Rejected: whiteboard limit reached for this conversation. Explain in words.";

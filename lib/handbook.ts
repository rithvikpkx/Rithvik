/** The handbook's documents: a small Markdown reader and everything the pages derive from it (sections, the strip of
 *  squares, what to read aloud, the interview's questions). Pure, no "@/" imports, so node:test and scripts can load it. */

export type HandbookRow = { id: string; title: string; covers: string; body: string; pos: number; updated_at: string };

export type Inline = { t: "text"; s: string } | { t: "code"; s: string } | { t: "b"; kids: Inline[] } | { t: "i"; kids: Inline[] } | { t: "a"; href: string; kids: Inline[] };
export type Block =
  | { t: "p" | "quote" | "fig"; text: string }
  | { t: "h"; n: number; text: string }
  | { t: "ul" | "ol"; items: string[]; from: number }
  | { t: "table"; head: string[]; rows: string[][] };
/** A paragraph that opens with a bold phrase, with what follows it: a question and its answer, or one thing that went wrong. */
export type Entry = { t: "entry"; title: string; body: Block[] };
export type Kind = "lead" | "body" | "why" | "wrong" | "limits" | "questions" | "files";
export type Section = { id: string; title: string; kind: Kind; items: (Block | Entry)[]; text: string; words: number };
export type Doc = Omit<HandbookRow, "body"> & { short: string; words: number; minutes: number; note: string[]; sections: Section[]; planned: boolean };

const KINDS: [RegExp, Kind][] = [[/^in 30 seconds/i, "lead"], [/went wrong/i, "wrong"], [/question/i, "questions"], [/limits|weak spots/i, "limits"], [/where to look/i, "files"], [/decisions/i, "why"]];
export const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const DOC_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Addresses under /admin/handbook that are pages, not documents. */
export const RESERVED = ["new", "interview"];
const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;

const INLINE = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*((?:[^*]|\*(?!\*))+?)\*\*|\*([^*\s][^*]*)\*/g;
/** Bold, italics, code and links in one line of text. Anything unclosed stays as typed. */
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ t: "text", s: text.slice(at, m.index) });
    at = m.index + m[0].length;
    if (m[1] !== undefined) out.push({ t: "code", s: m[1] });
    else if (m[2] !== undefined) out.push({ t: "a", href: m[3], kids: inline(m[2]) });
    else out.push({ t: m[4] !== undefined ? "b" : "i", kids: inline(m[4] ?? m[5]) });
  }
  if (at < text.length) out.push({ t: "text", s: text.slice(at) });
  return out;
}
/** Text without its formatting. */
export const plain = (text: string): string => inline(text).map(function flat(x: Inline): string { return "kids" in x ? x.kids.map(flat).join("") : x.s; }).join("");
/** The document a link such as `data.md` points to, or null. */
export const docLink = (href: string): string | null => /^([a-z0-9-]+)\.md$/.exec(href)?.[1] ?? null;

/** A list item with a checkbox: "[ ] to do", "[x] done". */
export const TASK = /^\[([ xX])\] /;
const STARTS = /^(```|#{1,3} |\||>|[-*] |\d+\. )/;
/** Markdown to a flat list of blocks: headings, paragraphs, lists, quotes, tables and fenced text. */
export function blocks(md: string): Block[] {
  const L = md.replace(/\r\n/g, "\n").split("\n"), out: Block[] = [];
  let i = 0;
  const take = (on: (l: string) => boolean) => { const b: string[] = []; while (i < L.length && on(L[i])) b.push(L[i++]); return b; };
  while (i < L.length) {
    const l = L[i], h = /^(#{1,3}) (.*)$/.exec(l), li = /^(?:[-*]|(\d+)\.) /.exec(l);
    if (!l.trim()) i++;
    else if (l.startsWith("```")) { i++; const b = take((x) => !x.startsWith("```")); i++; out.push({ t: "fig", text: b.join("\n") }); }
    else if (h) { i++; out.push({ t: "h", n: h[1].length, text: h[2] }); }
    else if (l.startsWith("|")) {
      const rows = take((x) => x.startsWith("|")).map((r) => r.replace(/^\||\|\s*$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|")));
      out.push({ t: "table", head: rows[0], rows: rows.slice(2) });
    } else if (l.startsWith(">")) out.push({ t: "quote", text: take((x) => x.startsWith(">")).map((x) => x.replace(/^> ?/, "")).join("\n") });
    else if (li) {
      const num = li[1] !== undefined, items: string[] = [];
      while (i < L.length) {
        const k = (num ? /^\d+\. (.*)$/ : /^[-*] (.*)$/).exec(L[i]);
        if (k) items.push(k[1]); else if (/^\s+\S/.test(L[i])) items[items.length - 1] += ` ${L[i].trim()}`; else break;
        i++;
      }
      out.push({ t: num ? "ol" : "ul", items, from: num ? Number(li[1]) : 1 });
    } else { const first = L[i++]; out.push({ t: "p", text: [first, ...take((x) => !!x.trim() && !STARTS.test(x))].join(" ") }); }
  }
  return out;
}

/** Groups blocks under the bold phrase that opens them, in the sections made of questions or of things that went wrong. */
function entries(list: Block[]): (Block | Entry)[] {
  const out: (Block | Entry)[] = [];
  for (const b of list) {
    const m = b.t === "p" ? /^\*\*((?:[^*]|\*(?!\*))+?)\*\*\s*([\s\S]*)$/.exec(b.text) : null, last = out.at(-1);
    if (m) out.push({ t: "entry", title: m[1], body: m[2] ? [{ t: "p", text: m[2] }] : [] });
    else if (b.t !== "h" && last?.t === "entry") last.body.push(b);
    else out.push(b);
  }
  return out;
}
const textOf = (b: Block | Entry): string =>
  b.t === "entry" ? [b.title, ...b.body.map(textOf)].join(" ") : b.t === "table" ? [b.head, ...b.rows].flat().join(" ") : "items" in b ? b.items.join(" ") : b.text;

/** Reads a document into sections. Text before the first heading becomes an untitled one; an opening quote is its note. */
export function readDoc({ body, ...row }: HandbookRow): Doc {
  const list = blocks(body), note: string[] = [], sections: Section[] = [];
  if (list[0]?.t === "quote") note.push(...(list.shift() as { text: string }).text.split("\n").filter((x) => x.trim()));
  const raw: { title: string; list: Block[] }[] = [];
  for (const b of list) {
    if (b.t === "h" && b.n < 3) raw.push({ title: b.text, list: [] });
    else { if (!raw.length) raw.push({ title: "", list: [] }); raw.at(-1)!.list.push(b); }
  }
  for (const r of raw) {
    const kind = KINDS.find(([re]) => re.test(r.title))?.[1] ?? "body";
    let id = slug(plain(r.title)) || "start";
    while (sections.some((s) => s.id === id)) id += "-2";
    const items = kind === "questions" || kind === "wrong" ? entries(r.list) : r.list, text = plain(items.map(textOf).join(" "));
    sections.push({ id, title: r.title, kind, items, text, words: wordCount(text) });
  }
  const words = wordCount(body);
  return { ...row, short: row.title.split(":")[0], words, minutes: Math.max(1, Math.round(words / 200)), note, sections, planned: /^### .*\(planned\)$/m.test(body) };
}

/** How many squares each section gets, at one per `per` words. */
export const squares = (d: Doc, per: number, min = 1): number[] => d.sections.map((s) => Math.max(min, Math.round(s.words / per)));

/** A stable short name for a piece of text (FNV-1a, two passes): keys the stored audio and the interview's questions. */
export function textKey(s: string): string {
  const pass = (seed: number) => { let h = seed; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36).padStart(7, "0"); };
  return pass(0x811c9dc5) + pass(0x1b873593);
}

/** One passage to read aloud. `at` names the element it belongs to on the page (long ones are several passages). */
export type Passage = { at: string; sec: string; text: string; key: string };
export const MAX_PASSAGE = 1100; // under /api's MAX_SPEAK_CHARS
/** Splits text at sentence ends into pieces of at most `max` characters. */
function pieces(text: string, max = MAX_PASSAGE): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const cut = rest.slice(0, max), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! ")), n = end > max / 3 ? end + 1 : Math.max(cut.lastIndexOf(" "), 1);
    out.push(rest.slice(0, n).trim());
    rest = rest.slice(n).trim();
  }
  return rest ? [...out, rest] : out;
}
const stop = (s: string) => (/[.!?:]["”)]?$/.test(s) ? s : `${s}.`);
/** Everything to read aloud, in page order. A diagram is named and passed over, a table is read row by row, and the
 *  file list is left out. The `at` ids match the ones the page puts on its elements (components/admin/handbook/Blocks). */
export function passages(d: Doc): Passage[] {
  const out: Passage[] = [];
  const add = (sec: string, at: string, text: string) => { for (const p of pieces(plain(text).replace(/→/g, "").replace(/\s+/g, " "))) if (/[a-z0-9]/i.test(p)) out.push({ at, sec, text: p, key: textKey(p) }); };
  for (const s of d.sections) {
    if (s.kind === "files") continue;
    if (s.title) add(s.id, s.id, stop(s.title));
    const walk = (list: (Block | Entry)[], base: string) => list.forEach((b, i) => {
      const at = `${base}.${i}`;
      if (b.t === "entry") { add(s.id, at, stop(b.title)); walk(b.body, at); }
      else if (b.t === "fig") add(s.id, at, "There is a diagram here, on the page.");
      else if (b.t === "table") b.rows.forEach((r, k) => add(s.id, `${at}.${k}`, r.map((c, j) => (c ? stop(j && b.head[j] ? `${b.head[j]}: ${c}` : c) : "")).filter(Boolean).join(" ")));
      else if ("items" in b) b.items.forEach((x, k) => add(s.id, `${at}.${k}`, x.replace(TASK, "")));
      else add(s.id, at, b.t === "h" ? stop(b.text.replace(/ \((built|planned)\)$/, ", $1")) : b.text);
    });
    walk(s.items, s.id);
  }
  return out;
}

/** A question the handbook already answers. */
export type Question = { key: string; doc: string; short: string; sec: string; q: string; answer: string };
/** Every question in the documents' question sections, with the written answer. */
export function questions(docs: Doc[]): Question[] {
  return docs.flatMap((d) => d.sections.filter((s) => s.kind === "questions").flatMap((s) => s.items.flatMap((e) => {
    if (e.t !== "entry" || !e.title.includes("?")) return [];
    const q = plain(e.title).replace(/^\d+\.\s*/, ""), answer = plain(e.body.map(textOf).join(" ")).replace(/\s*→.*$/, "").trim();
    return answer ? [{ key: `${d.id}.${textKey(q)}`, doc: d.id, short: d.short, sec: s.id, q, answer }] : [];
  })));
}

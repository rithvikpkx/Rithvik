/** A small syntax highlighter for the code window: one generic tokenizer driven by a per-language grammar (comment
 *  markers, string quotes, a keyword set). It is deliberately approximate (no regex literals, no nesting): enough to
 *  make comments, strings, numbers and keywords readable in the languages of Rithvik's linked repos. The result is
 *  plain data, rendered as React spans (never innerHTML). Pure (no "@/" imports) so node:test can load it. */

/** A run of one kind: "" plain, c comment, s string, n number, k keyword. */
export type Tok = { t: "" | "c" | "s" | "n" | "k"; s: string };

/** `line`: markers that comment out the rest of a line. `block`: [open, close] of a comment that may span lines.
 *  `quotes`: characters that open a one-line string. `multi`: delimiters of strings that may span lines. `ci`:
 *  keywords match in any case. */
type Grammar = { kw?: string; line?: string[]; block?: [string, string]; quotes?: string; multi?: string[]; ci?: boolean };

const C_BLOCK: [string, string] = ["/*", "*/"];
const GRAMMARS: Record<string, Grammar> = {
  js: { line: ["//"], block: C_BLOCK, quotes: "'\"", multi: ["`"], kw: "abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private protected public readonly return static super switch this throw true try type typeof undefined var void while yield" },
  py: { line: ["#"], quotes: "'\"", multi: ['"""', "'''"], kw: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return self True try while with yield" },
  // C, C++, Arduino, Java, C# and GLSL share one set: a word that is a keyword in any of them is rarely a name in the others
  c: { line: ["//"], block: C_BLOCK, quotes: "'\"", kw: "abstract auto bool boolean break case catch char class const continue default delete do double else enum explicit extends extern false final finally float for if implements import inline int interface long namespace new null nullptr operator override package private protected public return short signed sizeof static string struct super switch template this throw throws true try typedef uniform union unsigned using var virtual void volatile while" },
  go: { line: ["//"], block: C_BLOCK, quotes: "'\"", multi: ["`"], kw: "break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var" },
  // no ' quote: it would swallow lifetimes ('a) to the end of the line
  rs: { line: ["//"], block: C_BLOCK, quotes: "\"", kw: "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while" },
  sql: { line: ["--"], block: C_BLOCK, quotes: "'\"", ci: true, kw: "add alter and as begin by create declare default delete drop else end exists from function grant group having if index inner insert into join key left limit not null on or order policy primary references return returns revoke select set table then unique update values view when where" },
  css: { block: C_BLOCK, quotes: "'\"" },
  html: { block: ["<!--", "-->"], quotes: "\"" }, // no ' quote: page text is full of apostrophes
  json: { quotes: "\"", kw: "true false null" },
  // shell, YAML, TOML, Dockerfile, Makefile: "#" comments and quoted strings are what they share
  sh: { line: ["#"], quotes: "'\"", kw: "case do done elif else esac exit export false fi for function if in local null return then true while" },
  text: {},
};

/** The grammar ids this highlighter knows (lib/agent/code.ts langOf maps file extensions onto them). */
export const LANGS: readonly string[] = Object.keys(GRAMMARS);

const WORD = /[A-Za-z_$][\w$]*/y;
const NUMBER = /\d[\w.]*/y;
const kwSets = new Map<string, Set<string>>();
/** A grammar's keywords as a set, built once. */
function keywords(lang: string, g: Grammar): Set<string> {
  let k = kwSets.get(lang);
  if (!k) kwSets.set(lang, (k = new Set((g.kw ?? "").split(" ").filter(Boolean))));
  return k;
}

/** The index just past `end` in `text` searching from `i` (a backslash skips the next character), or -1 when the
 *  line runs out first. */
function closeAt(text: string, i: number, end: string): number {
  for (let j = i; j < text.length; j++) {
    if (text[j] === "\\") j++;
    else if (text.startsWith(end, j)) return j + end.length;
  }
  return -1;
}

/** Tokenizes `lines` of `lang` (an unknown id is plain text). State carries from line to line, so a block comment, a
 *  template literal or a docstring left open colours the lines after it; a quoted string left open ends with its line. */
export function highlight(lines: readonly string[], lang: string): Tok[][] {
  const g = GRAMMARS[lang] ?? GRAMMARS.text, kw = keywords(lang, g);
  if (g === GRAMMARS.text) return lines.map((s) => (s ? [{ t: "", s }] : [])); // prose (a README, an unknown type): nothing to colour
  let open: { end: string; t: "c" | "s" } | null = null; // the multi-line comment or string the previous line left open
  return lines.map((text) => {
    const toks: Tok[] = [];
    /** Appends text of kind `t`, merged into the previous run when it is the same kind. */
    const push = (t: Tok["t"], s: string) => {
      const last = toks[toks.length - 1];
      if (!s) return;
      if (last && last.t === t) last.s += s; else toks.push({ t, s });
    };
    /** Emits a comment or string from `i` to its closing `end`; left open, it takes the rest of the line. */
    const span = (i: number, from: number, end: string, t: "c" | "s", carries: boolean): number => {
      const j = closeAt(text, from, end);
      push(t, text.slice(i, j < 0 ? text.length : j));
      if (j < 0 && carries) open = { end, t };
      return j < 0 ? text.length : j;
    };
    let i = 0;
    if (open) { const o = open; open = null; i = span(0, 0, o.end, o.t, true); }
    while (i < text.length) {
      const ch = text[i];
      const multi = g.multi?.find((m) => text.startsWith(m, i));
      // in shell-like files "#" only opens a comment at the start of a word, so $# and ${#x} stay code
      const line = g.line?.find((m) => text.startsWith(m, i) && (lang !== "sh" || i === 0 || /\s/.test(text[i - 1])));
      if (g.block && text.startsWith(g.block[0], i)) i = span(i, i + g.block[0].length, g.block[1], "c", true);
      else if (line) { push("c", text.slice(i)); i = text.length; }
      else if (multi) i = span(i, i + multi.length, multi, "s", true);
      else if (g.quotes?.includes(ch)) i = span(i, i + 1, ch, "s", false);
      else {
        // sticky regexes read a whole word or number at i; a word is consumed whole, so digits inside names never match NUMBER
        WORD.lastIndex = NUMBER.lastIndex = i;
        const w = WORD.exec(text)?.[0], n = w ? undefined : NUMBER.exec(text)?.[0];
        if (w) push(kw.has(g.ci ? w.toLowerCase() : w) ? "k" : "", w);
        else if (n) push("n", n);
        else push("", ch);
        i += (w ?? n ?? ch).length;
      }
    }
    return toks;
  });
}

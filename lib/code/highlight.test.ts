import { test } from "node:test";
import assert from "node:assert/strict";
import { highlight, LANGS, type Tok } from "./highlight.ts";
import { LANG_BY_EXT, langOf } from "../agent/code.ts";

/** One line's tokens as "kind:text" strings, plain runs dropped, for compact assertions. */
const marks = (toks: Tok[]) => toks.filter((t) => t.t).map((t) => `${t.t}:${t.s}`);
const one = (line: string, lang: string) => marks(highlight([line], lang)[0]);
const kinds = (lines: string[], lang: string) => highlight(lines, lang).map((l) => l.map((t) => t.t || "-").join(""));

test("highlight: every line's tokens join back to the line, for every grammar", () => {
  const lines = ["const a = `x ${1}`; // done", "\tif (a) { return 'b\\'c' } /* open", "still */ x = 0x1F + 2.5", "", "# not js", "\"unterminated", "héllo wörld 你好"];
  for (const lang of [...LANGS, "nope"]) {
    const out = highlight(lines, lang);
    assert.equal(out.length, lines.length);
    out.forEach((toks, i) => assert.equal(toks.map((t) => t.s).join(""), lines[i], `${lang} line ${i}`));
  }
  assert.deepEqual(highlight([], "js"), []);
});

test("highlight: keywords, strings, numbers and comments in JS/TS", () => {
  assert.deepEqual(one("export const n = 42; // answer", "js"), ["k:export", "k:const", "n:42", "c:// answer"]);
  assert.deepEqual(one("const url = \"https://x.dev/a\"; let constant = classes", "js"), ["k:const", "s:\"https://x.dev/a\"", "k:let"]); // no // inside a string, no keyword inside a name
  assert.deepEqual(one("x = 'it\\'s' + name2", "js"), ["s:'it\\'s'"]); // escaped quote; the digit in name2 is not a number
});

test("highlight: a block comment and a template literal carry across lines", () => {
  assert.deepEqual(kinds(["a /* one", "two", "three */ b"], "js"), ["-c", "c", "c-"]);
  assert.deepEqual(kinds(["const s = `a", "b ${x}", "c`;", "return 1"], "js"), ["k-s", "s", "s-", "k-n"]);
  assert.deepEqual(kinds(["<!-- note", "more -->", "<p class=\"x\">"], "html"), ["c", "c", "-s-"]);
});

test("highlight: an unterminated quoted string ends with its line", () => {
  assert.deepEqual(kinds(["x = \"oops", "y = 2"], "js"), ["-s", "-n"]);
  assert.deepEqual(kinds(["msg = 'oops", "return msg"], "py"), ["-s", "k-"]);
});

test("highlight: Python docstrings span lines and # comments end them", () => {
  assert.deepEqual(kinds(["def f():", "    \"\"\"Doc", "    more", "    \"\"\"", "    return None  # done"], "py"), ["k-", "-s", "s", "s", "-k-k-c"]);
  assert.deepEqual(one("s = '# not a comment'", "py"), ["s:'# not a comment'"]);
});

test("highlight: each language's own markers", () => {
  assert.deepEqual(one("#include <x.h> // io", "c"), ["c:// io"]);
  assert.deepEqual(one("public static void main() { int n = 3; }", "c"), ["k:public", "k:static", "k:void", "k:int", "n:3"]);
  assert.deepEqual(one("func main() { defer f() }", "go"), ["k:func", "k:defer"]);
  assert.deepEqual(one("fn f<'a>(x: &'a str) -> u8 { let y = 1; }", "rs"), ["k:fn", "k:let", "n:1"]); // lifetimes are not strings
  assert.deepEqual(one("SELECT id FROM t WHERE n = 'a' -- pick", "sql"), ["k:SELECT", "k:FROM", "k:WHERE", "s:'a'", "c:-- pick"]);
  assert.deepEqual(one("{\"ok\": true, \"n\": 12}", "json"), ["s:\"ok\"", "k:true", "s:\"n\"", "n:12"]);
  assert.deepEqual(one("a { color: #fff; /* red */ }", "css"), ["c:/* red */"]);
  assert.deepEqual(one("echo \"$#\" # count", "sh"), ["s:\"$#\"", "c:# count"]);
  assert.deepEqual(one("n=${#arr[@]}", "sh"), []); // "#" inside a word is not a comment
  assert.deepEqual(one("const x = 1 // nothing here", "text"), []);
});

test("highlight: every extension the code window knows has a grammar", () => {
  for (const [ext, lang] of Object.entries(LANG_BY_EXT)) assert.ok(LANGS.includes(lang), `${ext} -> ${lang}`);
  assert.ok(LANGS.includes(langOf("notes.unknown")));
  // the languages of the linked repos and this site: Python, JS/JSX/TS/TSX, C++ (Arduino), SQL, CSS, HTML, JSON
  for (const p of ["app.py", "src/App.jsx", "server/index.js", "lib/x.ts", "components/X.tsx", "sketch.ino", "main.cpp", "db.sql", "site.css", "index.html", "package.json"]) {
    assert.notEqual(langOf(p), "text", p);
  }
});

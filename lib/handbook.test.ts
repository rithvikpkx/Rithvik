import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PASSAGE, blocks, docLink, inline, passages, plain, questions, readDoc, squares, textKey, type HandbookRow } from "./handbook.ts";

const row = (body: string): HandbookRow => ({ id: "songs", title: "Songs: the deck", covers: "", body, pos: 1, updated_at: "" });
const BODY = `> Checked today.

## In 30 seconds

It plays *mp3s*. See [data.md](data.md).

## How it works

\`\`\`
 A ──► B
## not a heading
\`\`\`

1. First
   and more
2. Second

| Decision | Why |
|---|---|
| One \`list\` | Simple |

### The meter (planned)

- a
- b

## What went wrong

**It was loud.** Very.

Then it was fixed.

## Likely questions

**1. Why mp3?** "Small files." → [data.md](data.md)

**Not a question.** No.

## Where to look

| File | What |
|---|---|
| \`lib/songs.ts\` | Songs |
`;

test("inline: formatting nests, and unclosed marks stay as typed", () => {
  assert.equal(plain("**Read *all* of `a*b`** now"), "Read all of a*b now");
  assert.equal(plain("2 * 3 and **open"), "2 * 3 and **open");
  assert.deepEqual(inline("[x](javascript:alert)")[0], { t: "a", href: "javascript:alert", kids: [{ t: "text", s: "x" }] }); // the renderer decides which links are real
  assert.equal(docLink("data.md"), "data"); assert.equal(docLink("https://a.b/c.md"), null); assert.equal(docLink("../x.md"), null);
});

test("blocks: fences hide headings, list items continue, tables split", () => {
  const b = blocks(BODY);
  assert.deepEqual(b.filter((x) => x.t === "h").map((x) => x.text).slice(0, 3), ["In 30 seconds", "How it works", "The meter (planned)"]);
  assert.deepEqual(b.find((x) => x.t === "ol"), { t: "ol", items: ["First and more", "Second"], from: 1 });
  assert.deepEqual(b.find((x) => x.t === "table"), { t: "table", head: ["Decision", "Why"], rows: [["One `list`", "Simple"]] });
  assert.deepEqual(blocks("text\n**odd").map((x) => x.t), ["p"]);
  assert.deepEqual(blocks("```\nnever closed"), [{ t: "fig", text: "never closed" }]);
  assert.deepEqual(blocks(""), []);
});

test("readDoc: sections, kinds, the note and grouped entries", () => {
  const d = readDoc(row(BODY));
  assert.deepEqual(d.sections.map((s) => s.kind), ["lead", "body", "wrong", "questions", "files"]);
  assert.equal(d.short, "Songs"); assert.deepEqual(d.note, ["Checked today."]); assert.equal(d.planned, true);
  const wrong = d.sections[2].items;
  assert.equal(wrong.length, 1); assert.equal(wrong[0].t === "entry" && wrong[0].body.length, 2);
  assert.equal(squares(d, 20).length, 5);
  assert.deepEqual(readDoc(row("just text")).sections.map((s) => [s.id, s.title]), [["start", ""]]);
  assert.deepEqual(readDoc(row("## A\n## A")).sections.map((s) => s.id), ["a", "a-2"]);
});

test("passages: page order, no file list, long text split without losing words", () => {
  const p = passages(readDoc(row(BODY)));
  assert.equal(p[0].text, "In 30 seconds."); assert.equal(p[1].text, "It plays mp3s. See data.md.");
  assert.ok(p.some((x) => x.text === "One list. Why: Simple.")); assert.ok(p.some((x) => x.text === "There is a diagram here, on the page."));
  assert.ok(!p.some((x) => /songs\.ts/.test(x.text))); assert.ok(!p.some((x) => /[→*`]/.test(x.text)));
  const long = "One sentence that goes on for a while. ".repeat(90).trim(), cut = passages(readDoc(row(long)));
  assert.ok(cut.length > 2 && cut.every((x) => x.text.length <= MAX_PASSAGE && x.at === "start.0"));
  assert.equal(cut.map((x) => x.text).join(" "), long);
  assert.ok(passages(readDoc(row("x".repeat(3000)))).every((x) => x.text.length <= MAX_PASSAGE));
});

test("questions: only real questions, with the pointer to more left out", () => {
  const q = questions([readDoc(row(BODY))]);
  assert.deepEqual(q.map((x) => [x.q, x.answer, x.doc]), [["Why mp3?", '"Small files."', "songs"]]);
  assert.notEqual(textKey("a"), textKey("b")); assert.equal(textKey("a").length, textKey("a longer text").length);
});

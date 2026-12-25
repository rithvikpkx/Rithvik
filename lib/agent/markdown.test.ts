import { test } from "node:test";
import assert from "node:assert/strict";
import { inlineTokens } from "./markdown.ts";

/** Joins the tokens back into a readable form: *em*, **strong**, `code`, [link](href). */
const show = (s: string) => inlineTokens(s).map((t) => (t.t === "text" ? t.v : t.t === "em" ? `<em>${t.v}</em>` : t.t === "strong" ? `<b>${t.v}</b>` : t.t === "code" ? `<c>${t.v}</c>` : `<a ${t.href}>${t.v}</a>`)).join("");

test("markdown: emphasis still works", () => {
  assert.equal(show("an *italic* word"), "an <em>italic</em> word");
  assert.equal(show("an _italic_ word"), "an <em>italic</em> word");
  assert.equal(show("_start_ and end *x*"), "<em>start</em> and end <em>x</em>");
  assert.equal(show("(_quoted_), **bold** and `code`"), "(<em>quoted</em>), <b>bold</b> and <c>code</c>");
  assert.equal(show("see [docs](https://x.dev/a_b)"), "see <a https://x.dev/a_b>docs</a>");
});

test("markdown: underscores and stars inside words or between spaces stay literal", () => {
  for (const s of [
    "It calls match_primary and match_secondary",
    "rate_limit_hit and __init__ methods",
    "github.com/x/my_repo and my_other",
    "5 * 3 = 15 and 2 * 4 = 8",
    "a*b*c is not emphasis",
    "snake_case_",
  ]) assert.equal(show(s), s, s);
});

test("markdown: inline code keeps its underscores and stars", () => {
  assert.equal(show("use `match_primary(*)` here"), "use <c>match_primary(*)</c> here");
});

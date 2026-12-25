import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture as C } from "../content/fixture.ts";
import { DESIGNS } from "../designs/registry.ts";
import { DESIGN_ABOUT } from "../designs/about.ts";
import { buildShow, parseItems } from "./show-each.ts";
import { MAX_LINE_WORDS } from "./tour.ts";

const looks = DESIGNS.map((d) => ({ id: d.id, name: d.name }));

test("every design has a description to say over it", () => {
  assert.deepEqual(DESIGNS.filter((d) => !DESIGN_ABOUT[d.id]).map((d) => d.id).filter((id) => id !== "classic"), []);
});
test("all looks: each once with a short line, ending on the visitor's own", () => {
  const s = buildShow(C, "looks", looks, undefined, "nimbus");
  assert.equal(s.length, looks.length);
  assert.equal(s.at(-1)!.id, "nimbus");
  assert.equal(new Set(s.map((x) => x.id)).size, s.length);
  for (const x of s) assert.ok(x.line && x.line.split(/\s+/).length <= MAX_LINE_WORDS, x.line);
});
test("named items keep their order and lines; unknown ones are left out", () => {
  const [a, b] = C.projects;
  const s = buildShow(C, "projects", [], [{ id: b.slug, say: "This one first" }, { id: "nope" }, { id: a.slug }]);
  assert.deepEqual(s.map((x) => x.id), [b.slug, a.slug]);
  assert.equal(s[0].line, "This one first.");
  assert.ok(s[1].line.startsWith(a.title));
  assert.equal(buildShow(C, "roles", []).length, C.experience.length);
});
test("items from a frame are rebuilt", () => {
  assert.equal(parseItems("x"), null);
  assert.deepEqual(parseItems(["Nimbus", { id: " foil ", say: 3 }, { say: "x" }, null]), [{ id: "nimbus" }, { id: "foil" }]);
});

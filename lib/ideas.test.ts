import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanIdea, grouped, type Idea } from "./ideas.ts";

test("cleanIdea keeps known fields, tidies them and says what is wrong", () => {
  assert.deepEqual(cleanIdea({ title: "  A\n lamp ", notes: "a\r\nb \n", status: "done", id: 9, pos: 3 }), { patch: { title: "A lamp", notes: "a\nb", status: "done" } });
  assert.deepEqual(cleanIdea({ notes: "" }), { patch: { notes: "" } });
  for (const bad of [{ title: " " }, { area: "" }, { title: "x".repeat(301) }, { area: "x".repeat(61) }, { notes: "x".repeat(20_001) }, { status: "maybe" }]) assert.ok("error" in cleanIdea(bad), JSON.stringify(bad).slice(0, 40));
});

test("grouped: building first, done last, empty groups only for their note", () => {
  const i = (id: number, status: Idea["status"], pos: number, area = "A"): Idea => ({ id, status, pos, area, title: `${id}`, notes: "", updated_at: "" });
  const areas = [{ name: "A", note: "", pos: 1 }, { name: "B", note: "why", pos: 2 }, { name: "C", note: "", pos: 3 }], list = [i(1, "done", 0), i(2, "idea", 2), i(3, "idea", 1), i(4, "building", 9)];
  assert.deepEqual(grouped(areas, list).map((g) => [g.area.name, g.ideas.map((x) => x.id)]), [["A", [4, 3, 2, 1]], ["B", []]]);
  assert.deepEqual(grouped(areas, list, (x) => x.status === "done", true).map((g) => [g.area.name, g.ideas.length]), [["A", 1]]);
});

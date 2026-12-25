import test from "node:test";
import assert from "node:assert/strict";
import { BY_ID } from "./registry.ts";
import { VIBES, VIBE_BY_NAME } from "./vibes.ts";

test("vibes: every recipe names real effects with real, in-range parameters", () => {
  assert.ok(VIBES.length >= 12);
  for (const v of VIBES) {
    assert.ok(v.steps.length >= 1 && v.steps.length <= 6, `${v.name}: 1-6 steps`);
    for (const s of v.steps) {
      const e = BY_ID.get(s.id);
      assert.ok(e, `${v.name}: unknown effect ${s.id}`);
      if (s.intensity !== undefined) assert.ok(s.intensity > 0 && s.intensity <= 1, `${v.name}: intensity`);
      for (const [k, val] of Object.entries(s.params ?? {})) {
        const p = e.params.find((x) => x.key === k);
        assert.ok(p, `${v.name}: ${s.id} has no param ${k}`);
        assert.ok(val >= p.min && val <= p.max, `${v.name}: ${s.id}.${k}=${val} outside ${p.min}..${p.max}`);
      }
    }
  }
});

test("vibes: names are unique, lowercase and dash-separated, and every one has words and a title", () => {
  assert.equal(VIBE_BY_NAME.size, VIBES.length);
  for (const v of VIBES) {
    assert.match(v.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(v.title && v.words.length >= 2);
  }
});

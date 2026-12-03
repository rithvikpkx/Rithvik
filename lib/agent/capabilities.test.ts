import test from "node:test";
import assert from "node:assert/strict";
import { EFFECTS } from "../darkroom/registry.ts";
import { VIBES } from "../darkroom/vibes.ts";
import { capabilityManifest } from "./capabilities.ts";
import { CONTROLS } from "./controls.ts";

test("capabilities: the manifest is deterministic and under 6,000 characters", () => {
  const m = capabilityManifest({ songs: 4 });
  assert.equal(m, capabilityManifest({ songs: 4 }));
  assert.ok(m.length < 6000, `manifest is ${m.length} chars`);
  assert.ok(m.startsWith("SITE CONTROLS"));
});

test("capabilities: it names every target, action, effect and preset exactly", () => {
  const m = capabilityManifest({ songs: 2 });
  for (const [id, t] of Object.entries(CONTROLS)) {
    assert.ok(m.includes(id), `target ${id}`);
    for (const a of Object.keys(t.actions)) assert.ok(m.includes(a), `${id}.${a}`);
  }
  for (const e of EFFECTS) assert.ok(m.includes(`  ${e.id} ${e.name} (`), `effect ${e.id}`);
  for (const v of VIBES) assert.ok(m.includes(v.name), `preset ${v.name}`);
  assert.ok(m.includes("n 1..2"), "track range follows the crate");
  assert.match(m, /Use operate for toys, performance mode and case sheets/);
});

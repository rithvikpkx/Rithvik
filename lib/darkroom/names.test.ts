import test from "node:test";
import assert from "node:assert/strict";
import { EFFECTS } from "./registry.ts";
import { FX_NAMES } from "./names.ts";

test("names: FX_NAMES matches the registry exactly (a new or renamed effect must be added here too)", () => {
  assert.deepEqual({ ...FX_NAMES }, Object.fromEntries(EFFECTS.map((e) => [e.id, e.name])));
});

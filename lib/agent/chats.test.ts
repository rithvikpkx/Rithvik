import { test } from "node:test";
import assert from "node:assert/strict";
import { VOICE_MODEL, chunks, dayAfter, dayStart, escapeLike, isShareable, parseFilters, placeLabel } from "./chats.ts";

test("parseFilters reads valid values and drops malformed ones", () => {
  assert.deepEqual(
    parseFilters({ q: "  rag ", email: "1", follow: "1", from: "2026-02-03", to: "2026-02-30" }),
    { q: "rag", email: true, followUp: true, from: "2026-02-03", to: null },
  );
  assert.deepEqual(parseFilters({}), { q: "", email: false, followUp: false, from: null, to: null });
  assert.equal(parseFilters({ q: ["a", "b"] }).q, "a");
  assert.equal(parseFilters({ q: "x".repeat(500) }).q.length, 100);
  assert.equal(parseFilters({ from: "2026-1-1" }).from, null);
});

test("escapeLike neutralises wildcards", () => {
  assert.equal(escapeLike("100%_a\\b"), "100\\%\\_a\\\\b");
});

test("dayAfter rolls over month ends", () => {
  assert.equal(dayAfter("2026-01-31"), "2026-02-01T00:00:00.000Z");
});

test("day bounds follow the owner's timezone, DST included", () => {
  const tz = "America/Indiana/Indianapolis";
  assert.equal(dayStart("2026-11-09", tz), "2026-11-09T05:00:00.000Z"); // EST, UTC-5
  assert.equal(dayAfter("2026-11-09", tz), "2026-11-10T05:00:00.000Z");
  assert.equal(dayStart("2026-07-04", tz), "2026-07-04T04:00:00.000Z"); // EDT, UTC-4
  assert.equal(dayAfter("2026-11-01", tz), "2026-11-02T05:00:00.000Z"); // the 25-hour day DST ends on
  assert.equal(dayStart("2026-11-09"), "2026-11-09T00:00:00.000Z"); // UTC by default
});

test("share pages leave out client-reported voice agent rows only", () => {
  assert.equal(isShareable({ role: "assistant", model: VOICE_MODEL }), false);
  assert.equal(isShareable({ role: "user", model: VOICE_MODEL }), true);
  assert.equal(isShareable({ role: "assistant", model: "gpt-4o-mini" }), true);
  assert.equal(isShareable({ role: "assistant", model: null }), true);
});

test("chunks splits ids for in() filters", () => {
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunks([], 2), []);
});

test("placeLabel joins what exists", () => {
  assert.equal(placeLabel({ city: "Boston", region: "MA", country: "US" }), "Boston, MA, US");
  assert.equal(placeLabel({ city: null, region: null, country: "US" }), "US");
  assert.equal(placeLabel({ city: null, region: null, country: null }), "—");
});

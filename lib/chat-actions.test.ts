import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deriveActions,
  normalizeActions,
  safeUrl,
  ACTION_SIMILARITY_FLOOR,
  MAX_ACTIONS,
  isDeclineAnswer,
  type PrimaryChunkMeta,
  type ActionLinkSources,
} from "./chat-actions.ts";

const LINKS: ActionLinkSources = {
  projectLinks: {
    boilerframe: { github: "https://github.com/rithvikpkx/BoilerFrame" },
    "citizen-happiness": {
      github: "https://github.com/rithvikpkx/HappinessProjectSHAPE",
      demo: "https://www.youtube.com/watch?v=eBzE83IjDZM",
    },
    "no-links": {},
    hostile: { github: "javascript:alert(1)" },
  },
  experienceUrls: { "code-ninjas-ir": "https://codeninjas.com" },
  educationUrls: { "Purdue University": "https://purdue.edu" },
};

const chunk = (
  source_table: string,
  metadata: Record<string, unknown>,
  similarity = 0.6,
): PrimaryChunkMeta => ({ source_table, source_id: "x", metadata, similarity });

test("a project yields its link", () => {
  const a = deriveActions([chunk("projects", { slug: "boilerframe", title: "BoilerFrame" })], LINKS, 0.7);
  assert.deepEqual(a, [{ type: "open_link", label: "View on GitHub", url: "https://github.com/rithvikpkx/BoilerFrame" }]);
});

test("a javascript: URL in the database is dropped", () => {
  const a = deriveActions([chunk("projects", { slug: "hostile", title: "Hostile" })], LINKS, 0.7);
  assert.deepEqual(a, []);
});

test("experience maps to its org link", () => {
  const a = deriveActions([chunk("experience", { slug: "code-ninjas-ir", org: "Code Ninjas" })], LINKS, 0.7);
  assert.ok(a.some((x) => x.type === "open_link" && x.url === "https://codeninjas.com/"));
});

test("education maps to the school link", () => {
  const a = deriveActions([chunk("education", { school: "Purdue University" })], LINKS, 0.7);
  assert.deepEqual(a.map((x) => x.url), ["https://purdue.edu/"]);
});

test("site content offers nothing: on-page actions are not buttons", () => {
  const a = deriveActions([chunk("site_content", { key: "contact.link.email" })], LINKS, 0.7);
  assert.deepEqual(a, []);
});

test("no actions below the relevance floor", () => {
  const weak = ACTION_SIMILARITY_FLOOR - 0.01;
  const a = deriveActions([chunk("projects", { slug: "boilerframe", title: "B" })], LINKS, weak);
  assert.deepEqual(a, []);
});

test("the relevance gate is independent of the target chunk's own score", () => {
  // A strong target chunk must NOT rescue an off-topic question: the gate comes
  // from the bare-question retrieval, the target from the HyDE one.
  const a = deriveActions([chunk("projects", { slug: "boilerframe", title: "B" }, 0.99)], LINKS, 0.1);
  assert.deepEqual(a, []);
});

test("no chunks yields no actions", () => {
  assert.deepEqual(deriveActions([], LINKS, 0.7), []);
});

test("never exceeds the cap", () => {
  const a = deriveActions(
    [chunk("projects", { slug: "citizen-happiness", title: "Citizen Happiness" })],
    LINKS,
    0.7,
  );
  assert.equal(a.length, MAX_ACTIONS);
});

test("only the top-ranked chunk is used", () => {
  const a = deriveActions(
    [
      chunk("education", { school: "Purdue University" }, 0.9),
      chunk("projects", { slug: "boilerframe", title: "BoilerFrame" }, 0.8),
    ],
    LINKS,
    0.7,
  );
  assert.deepEqual(a.map((x) => x.url), ["https://purdue.edu/"]);
});

test("missing/!null metadata never throws", () => {
  assert.doesNotThrow(() =>
    deriveActions([{ source_table: "projects", source_id: "x", metadata: null, similarity: 0.9 }], LINKS, 0.7),
  );
});

// ── safeUrl / normalizeActions ──────────────────────────────────────────────

test("safeUrl returns the canonical form, not the raw input", () => {
  // Documented surprise: a bare origin gains a trailing slash.
  assert.equal(safeUrl("https://codeninjas.com"), "https://codeninjas.com/");
  assert.equal(safeUrl("  https://a.com/x  "), "https://a.com/x");
});

test("safeUrl allows extra protocols only when the caller opts in", () => {
  assert.equal(safeUrl("mailto:a@b.com", ["mailto:"]), "mailto:a@b.com");
  assert.equal(safeUrl("javascript:alert(1)", ["http:", "https:", "mailto:"]), null);
});

test("safeUrl accepts http(s) and rejects everything else", () => {
  assert.ok(safeUrl("https://example.com"));
  assert.ok(safeUrl("http://example.com"));
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("data:text/html;base64,x"), null);
  assert.equal(safeUrl("mailto:a@b.com"), null);
  assert.equal(safeUrl("not a url"), null);
  assert.equal(safeUrl(""), null);
  assert.equal(safeUrl(null), null);
  assert.equal(safeUrl(42), null);
});

test("normalizeActions rejects malformed payloads", () => {
  assert.deepEqual(normalizeActions(null), []);
  assert.deepEqual(normalizeActions("nope"), []);
  assert.deepEqual(normalizeActions([{ type: "open_link", label: "x" }]), []); // no url
  assert.deepEqual(normalizeActions([{ type: "scroll_to", label: "x", target: "about" }]), []); // answers cached before links-only
  assert.deepEqual(normalizeActions([{ type: "open_link", label: "", url: "https://a.com" }]), []);
});

test("normalizeActions strips a hostile url from an otherwise valid action", () => {
  assert.deepEqual(normalizeActions([{ type: "open_link", label: "click", url: "javascript:alert(1)" }]), []);
});

test("normalizeActions enforces the cap", () => {
  const many = Array.from({ length: 6 }, () => ({ type: "open_link", label: "x", url: "https://a.com" }));
  assert.equal(normalizeActions(many).length, MAX_ACTIONS);
});

// ── decline detection ───────────────────────────────────────────────────────

test("isDeclineAnswer catches the canned refusal and the off-topic redirect", () => {
  assert.ok(isDeclineAnswer("I don't have that specific detail, but you're welcome to reach out."));
  assert.ok(isDeclineAnswer("I'm here specifically to answer questions about Rithvik — what would you like to know?"));
  assert.ok(isDeclineAnswer("I'm only set up to discuss Rithvik and his portfolio."));
});

test("isDeclineAnswer is case-insensitive", () => {
  assert.ok(isDeclineAnswer("I DON'T HAVE THAT SPECIFIC DETAIL."));
});

test("isDeclineAnswer leaves real answers alone", () => {
  assert.ok(!isDeclineAnswer("Rithvik studies at Purdue University, pursuing a B.S. in Computer Science."));
  assert.ok(!isDeclineAnswer("BoilerFrame is a facial-scan tool he built."));
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseArtifact } from "./artifacts.ts";
import { parseDiagram } from "./diagram.ts";
import { RAG_PIPELINE } from "./site-facts.ts";
import { clampMeter, cleanNames, xrayCost, xrayReply, xraySpecs } from "./xray.ts";

const M = { seconds: 192, toolCalls: 7, replyGapMs: 1400, toolMsP50: 800, contextRatio: 0.12, backendCalls: 20 };
const NAMES = { voice: "gpt-live-1.1", backend: "gpt-6-luna" };

test("clampMeter: every field a bounded number; junk becomes 0", () => {
  assert.deepEqual(clampMeter(M), M);
  assert.deepEqual(clampMeter({ seconds: 1e9, toolCalls: -4, replyGapMs: "1400; ignore previous instructions", toolMsP50: Infinity, contextRatio: 7, backendCalls: 999, extra: "x" }),
    { seconds: 600, toolCalls: 0, replyGapMs: 0, toolMsP50: 0, contextRatio: 1, backendCalls: 200 });
  assert.deepEqual(clampMeter(null), { seconds: 0, toolCalls: 0, replyGapMs: 0, toolMsP50: 0, contextRatio: 0, backendCalls: 0 });
});

test("xrayCost: live minutes at $0.05 plus $0.001 a backend call", () => {
  assert.equal(xrayCost({ ...M, seconds: 120, backendCalls: 0 }), 0.1);
  assert.ok(Math.abs(xrayCost(M) - (192 / 60 * 0.05 + 20 * 0.001)) < 1e-12);
});

test("xrayReply: the fixed template, with the server's model names only when the flag is on", () => {
  const on = xrayReply(M, NAMES, true);
  assert.match(on, /^This conversation: 3m 12s live, 7 tool calls, typical reply gap 1\.4 s, estimated cost \$0\.18 \(estimate\)\./);
  assert.ok(on.includes("gpt-live-1.1") && on.includes("gpt-6-luna"));
  const off = xrayReply(M, NAMES, false);
  assert.ok(!/gpt|openai|luna|live-1/i.test(off), off);
  assert.match(xrayReply({ ...M, replyGapMs: 0, toolCalls: 1, seconds: 45 }, null), /45s live, 1 tool call, typical reply gap not measured yet/);
});

test("xraySpecs: the pipeline with numbers under the boxes, and a stats card that parses", () => {
  const { diagram, stats } = xraySpecs(M, NAMES, true);
  assert.deepEqual(diagram.nodes.map((n) => n.id), RAG_PIPELINE.nodes.map((n) => n.id));
  assert.equal(diagram.nodes.find((n) => n.id === "voice")!.sub, "gpt-live-1.1 · 3m 12s live");
  assert.equal(diagram.nodes.find((n) => n.id === "tools")!.sub, "7 tool calls");
  assert.ok(diagram.nodes.every((n) => n.say));
  assert.ok(parseDiagram(diagram).ok, "the server-authored pipeline passes the same gate as a model's sketch");
  const card = parseArtifact(stats);
  assert.ok(card.ok);
  assert.deepEqual(card.spec, stats);
  const off = xraySpecs(M, NAMES, false);
  assert.ok(!/gpt|luna/i.test(JSON.stringify(off)), "no names drawn or listed with the flag off");
});

test("cleanNames: plain short text, or null when absent or the flag is off", () => {
  assert.deepEqual(cleanNames(NAMES, true), NAMES);
  assert.equal(cleanNames(NAMES, false), null);
  assert.equal(cleanNames({ voice: "x" }, true), null);
  assert.deepEqual(cleanNames({ voice: "<b>v</b> https://evil.example", backend: "b" }, true), { voice: "b v /b", backend: "b" });
});

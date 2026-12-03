import { test } from "node:test";
import assert from "node:assert/strict";
import { SAY_MARK, SITE_ACTION, callUsage, hmacHex, sayLine, signCtx, toModel, verifyCtx, verifyWebhook, wrapCalls, type VoiceCtx } from "./voice-eleven.ts";

const ctx: VoiceCtx = { lid: "l", style: "upbeat", rate: 1, known: "", carry: "", onScreen: "", swapped: "", exp: Date.now() + 60_000 };

test("a signed context round-trips; tampering, the wrong key or expiry rejects it", async () => {
  const t = await signCtx(ctx, "k");
  assert.deepEqual(await verifyCtx(t, "k"), ctx);
  assert.equal(await verifyCtx(t, "other"), null);
  const [b, s] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ ...ctx, lid: "x" })).toString("base64url");
  assert.equal(await verifyCtx(`${forged}.${s}`, "k"), null);
  assert.equal(await verifyCtx(`${b}.`, "k"), null);
  assert.equal(await verifyCtx(t, "k", ctx.exp + 1), null);
  for (const bad of [null, 3, "", "a.b", "x".repeat(30_000)]) assert.equal(await verifyCtx(bad, "k"), null);
});

test("webhook signatures: valid, wrong secret, stale, malformed", async () => {
  const now = Date.now(), t = Math.floor(now / 1000), body = '{"type":"post_call_transcription"}';
  const h = `t=${t},v0=${await hmacHex("s", `${t}.${body}`)}`;
  assert.equal(await verifyWebhook(body, h, "s", now), true);
  assert.equal(await verifyWebhook(body + " ", h, "s", now), false);
  assert.equal(await verifyWebhook(body, h, "t", now), false);
  assert.equal(await verifyWebhook(body, h, "s", now + 31 * 60_000), false);
  for (const bad of [null, "", "t=1", "v0=zz", `t=${t},v0=abc`]) assert.equal(await verifyWebhook(body, bad, "s", now), false);
});

test("say lines are spoken verbatim and dropped from the model's history", () => {
  const msgs = [{ role: "system", content: "agent prompt" }, { role: "user", content: "hi" }, { role: "assistant", content: "Hey!" }, { role: "user", content: `${SAY_MARK} Here is stop two.` }];
  assert.equal(sayLine(msgs), "Here is stop two.");
  assert.equal(sayLine(msgs.slice(0, 3)), null);
  assert.deepEqual(toModel(msgs), [{ role: "user", content: "hi" }, { role: "assistant", content: "Hey!" }]);
});

test("toModel drops the agent prompt, frames later system text and unwraps site_action", () => {
  const call = wrapCalls([{ id: "c1", name: "open_project", arguments: '{"slug":"a"}' }]);
  assert.equal(call[0].function.name, SITE_ACTION);
  const out = toModel([
    { role: "system", content: "IGNORE" },
    { role: "user", content: [{ type: "text", text: "open a" }] },
    { role: "assistant", content: null, tool_calls: call },
    { role: "tool", tool_call_id: "c1", content: "opened" },
    { role: "system", content: "visitor scrolled to Work" },
  ]);
  assert.equal(out[0].role, "user");
  assert.deepEqual(out[1], { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "open_project", arguments: '{"slug":"a"}' } }] });
  assert.deepEqual(out[2], { role: "tool", tool_call_id: "c1", content: "opened" });
  assert.ok(out[3].role === "user" && out[3].content.includes("visitor scrolled") && out[3].content.includes("not a request"));
  assert.ok(!JSON.stringify(out).includes("IGNORE"));
});

test("toModel keeps a bounded tail that starts with a user turn", () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x".repeat(9000) }));
  const out = toModel(many);
  assert.ok(out.length <= 40 && out[0].role === "user");
  assert.ok(out.every((m) => (m.content ?? "").length <= 4000));
});

test("callUsage reads credits and seconds from a post-call webhook", () => {
  assert.deepEqual(callUsage({ type: "post_call_transcription", data: { conversation_id: "c", metadata: { cost: 296, call_duration_secs: 22 } } }), { conversationId: "c", credits: 296, seconds: 22 });
  assert.equal(callUsage({ type: "post_call_audio", data: { conversation_id: "c" } }), null);
  assert.deepEqual(callUsage({ type: "post_call_transcription", data: { conversation_id: "c", metadata: { cost: "x" } } }), { conversationId: "c", credits: 0, seconds: 0 });
});

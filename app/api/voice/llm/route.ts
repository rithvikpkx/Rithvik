import { timingSafeEqual } from "node:crypto";
import { voicePrompts } from "@/lib/agent/voice-session";
import { voiceAgentInstructions } from "@/lib/agent/live-prompt";
import { LIVE_BACKEND_MODEL, streamChat } from "@/lib/openai";
import { chunk, sayLine, toModel, verifyCtx, wrapCalls, type ElMessage } from "@/lib/voice-eleven";

const MAX_TOKENS = 1200; // a spoken reply is a few sentences; tool arguments (a diagram, a code walk) need the headroom
const MAX_BODY = 400_000;

/** Constant-time check of the bearer secret ElevenLabs sends with every custom-LLM request. */
function authorized(req: Request): boolean {
  const want = process.env.VOICE_LLM_SECRET, got = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!want || !got) return false;
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** POST, OpenAI chat-completions shaped: ElevenLabs voice mode's "custom LLM". ElevenLabs does speech-to-text,
 *  turn-taking and the voice; this route writes every answer, so the grounding, the privacy rules and the tools stay
 *  in this codebase.
 *  - Only ElevenLabs may call it (VOICE_LLM_SECRET as a bearer token), and only for a conversation /api/voice/live
 *    started: the signed visitor context arrives as `elevenlabs_extra_body.ctx` on every turn.
 *  - The prompt is rebuilt here each turn (voice + backend rules merged, the live profile and resume), and anything
 *    ElevenLabs sent as a system prompt is dropped (lib/voice-eleven toModel).
 *  - A line the page asked to be said (SAY_MARK) is streamed back verbatim, with no model call.
 *  - Tool calls go back wrapped as the agent's one client tool, site_action; the page runs them via /api/voice/tool.
 *  - The model's tokens are recorded by streamChat (feature "voice"). */
export async function POST(req: Request) {
  // refusals are logged by reason and field names only (never values): ElevenLabs reports only "custom_llm generation failed"
  if (!authorized(req)) { console.warn("[voice] llm refused: bad or missing bearer", { auth: req.headers.has("authorization"), secret: !!process.env.VOICE_LLM_SECRET }); return Response.json({ error: "Unauthorized." }, { status: 401 }); }
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Too large." }, { status: 413 });
  let body: { messages?: ElMessage[]; elevenlabs_extra_body?: { ctx?: unknown } };
  try { body = JSON.parse(raw); } catch { console.warn("[voice] llm refused: body is not JSON"); return Response.json({ error: "Invalid request." }, { status: 400 }); }
  const ctx = await verifyCtx(body.elevenlabs_extra_body?.ctx, process.env.VOICE_LLM_SECRET!);
  if (!ctx) { console.warn("[voice] llm refused: no valid visitor context", { keys: Object.keys(body ?? {}), extra: Object.keys(body.elevenlabs_extra_body ?? {}) }); return Response.json({ error: "Unknown conversation." }, { status: 403 }); }
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  console.info("[voice] llm turn", { path: new URL(req.url).pathname, messages: msgs.length, stream: (body as { stream?: unknown }).stream });
  const model = LIVE_BACKEND_MODEL;
  const enc = new TextEncoder();
  const sse = (gen: () => AsyncGenerator<string>) => new Response(new ReadableStream({
    async start(c) {
      try { for await (const s of gen()) c.enqueue(enc.encode(s)); }
      catch (e) { console.error("[voice] llm failed:", (e as Error).message); c.enqueue(enc.encode(chunk(model, { content: "Sorry, I lost my train of thought. Could you say that again?" }, "stop"))); }
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  }), { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });

  const line = sayLine(msgs);
  if (line) return sse(async function* () { yield chunk(model, { role: "assistant", content: line }); yield chunk(model, {}, "stop"); });

  const p = await voicePrompts({ style: ctx.style, rate: ctx.rate, swapped: ctx.swapped, known: ctx.known || null, carry: ctx.carry, onScreen: ctx.onScreen });
  const messages = [{ role: "system" as const, content: voiceAgentInstructions(p.instructions, p.backend) }, ...toModel(msgs)];
  const stream = await streamChat({ model, messages, maxTokens: MAX_TOKENS, reasoningEffort: "none", tools: p.tools, cacheKey: "rag-voice", signal: req.signal, feature: "voice" });
  return sse(async function* () {
    yield chunk(model, { role: "assistant", content: "" });
    let called = false;
    for await (const e of stream) {
      if ("text" in e) yield chunk(model, { content: e.text });
      else if ("toolCalls" in e && e.toolCalls.length) { called = true; yield chunk(model, { tool_calls: wrapCalls(e.toolCalls) }); }
    }
    yield chunk(model, {}, called ? "tool_calls" : "stop");
  });
}

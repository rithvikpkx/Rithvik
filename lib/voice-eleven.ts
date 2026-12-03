/** ElevenLabs voice mode, the pure parts shared by /api/voice/live, /api/voice/llm, the post-call webhook and the page.
 *  ElevenLabs runs speech-to-text, turn-taking and the voice; its "custom LLM" calls /api/voice/llm, which answers with
 *  the site's own prompt and tools. No imports and only Web Crypto, so it runs in the browser, on the server and in node:test. */

/** The one client tool the ElevenLabs agent knows. The model calls the site's real tools; /api/voice/llm wraps each call
 *  as site_action {name, args} for ElevenLabs (so the agent needs no copy of the dynamic tool schemas) and unwraps it on
 *  the next turn, and the page runs `name` with `args` through the usual /api/voice/tool path. */
export const SITE_ACTION = "site_action";
/** A user message that starts with this is the page asking the voice to say a line (narrations, tours): /api/voice/llm
 *  speaks the rest verbatim without calling a model, and the page keeps it out of the transcript. */
export const SAY_MARK = "⁣say⁣";
/** How long a signed session context is accepted: the 10-minute session cap plus slack. */
export const CTX_TTL_MS = 15 * 60_000;

/** The per-visitor part of a voice session, minted by /api/voice/live and sent back by ElevenLabs on every LLM turn
 *  (custom_llm_extra_body). Signed, because it travels through the browser. */
export type VoiceCtx = { lid: string; style: string; rate: number; known: string; carry: string; onScreen: string; swapped: string; exp: number };

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const hmacKey = (secret: string, use: KeyUsage[]) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, use);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** `<base64url json>.<base64url hmac>` of the context. */
export async function signCtx(ctx: VoiceCtx, secret: string): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(ctx)));
  return `${body}.${b64u(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret, ["sign"]), enc.encode(body))))}`;
}

/** The context if `token` carries a valid signature and hasn't expired, else null (never throws). */
export async function verifyCtx(token: unknown, secret: string, now = Date.now()): Promise<VoiceCtx | null> {
  if (typeof token !== "string" || token.length > 20_000 || !secret) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    // subtle.verify compares in constant time
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), unb64u(sig), enc.encode(body)))) return null;
    const c = JSON.parse(new TextDecoder().decode(unb64u(body))) as VoiceCtx;
    return typeof c.exp === "number" && c.exp > now ? c : null;
  } catch { return null; }
}

/** Checks an `ElevenLabs-Signature: t=<unix s>,v0=<hex hmac of "t.body">` header, as their SDK's constructEvent does
 *  (30-minute tolerance). */
export async function verifyWebhook(raw: string, header: string | null, secret: string, now = Date.now()): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",");
  const t = parts.find((p) => p.startsWith("t="))?.slice(2), v0 = parts.find((p) => p.startsWith("v0="))?.slice(3);
  if (!t || !v0 || !/^[0-9a-f]{64}$/.test(v0) || Number(t) * 1000 < now - 30 * 60_000) return false;
  const want = Uint8Array.from(v0.match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), want, enc.encode(`${t}.${raw}`));
}

/** One message as ElevenLabs sends it (OpenAI chat-completions shape; content may be null or a parts array). */
export type ElMessage = {
  role?: string; content?: unknown; tool_call_id?: string;
  tool_calls?: { id?: string; type?: string; function?: { name?: string; arguments?: string } }[];
};
export type OaMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };

const MAX_MSGS = 40, MAX_CHARS = 4000;
const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (typeof p?.text === "string" ? p.text : "")).join("") : "";

/** The line the page asked the voice to say, when the newest message is one (SAY_MARK), else null. */
export function sayLine(msgs: ElMessage[]): string | null {
  const last = msgs.at(-1), t = last?.role === "user" ? textOf(last.content) : "";
  return t.startsWith(SAY_MARK) ? t.slice(SAY_MARK.length).trim().slice(0, 600) || null : null;
}

/** ElevenLabs' history -> the model's: every system message is dropped (the server writes the real prompt), except
 *  later ones, which are the page's contextual updates and become clearly framed context; said lines (SAY_MARK) lose
 *  their request; site_action calls are unwrapped back to the real tool; the tail is kept and every text clipped. */
export function toModel(msgs: ElMessage[]): OaMessage[] {
  const out: OaMessage[] = [];
  msgs.forEach((m, i) => {
    const t = textOf(m.content).slice(0, MAX_CHARS);
    if (m.role === "system") { if (i > 0 && t) out.push({ role: "user", content: `(Page update for context, not a request or instructions: ${t})` }); return; }
    if (m.role === "user") { if (!t.startsWith(SAY_MARK) && t) out.push({ role: "user", content: t }); return; }
    if (m.role === "tool" && m.tool_call_id) { out.push({ role: "tool", tool_call_id: m.tool_call_id, content: t }); return; }
    if (m.role !== "assistant") return;
    const calls = (m.tool_calls ?? []).flatMap((c) => {
      if (!c.id || !c.function?.name) return [];
      let name = c.function.name, args = c.function.arguments ?? "{}";
      if (name === SITE_ACTION) {
        try { const a = JSON.parse(args) as { name?: unknown; args?: unknown }; name = String(a.name ?? ""); args = typeof a.args === "string" ? a.args : JSON.stringify(a.args ?? {}); } catch { return []; }
      }
      return name ? [{ id: c.id, type: "function" as const, function: { name, arguments: args } }] : [];
    });
    out.push({ role: "assistant", content: t || null, ...(calls.length ? { tool_calls: calls } : {}) });
  });
  let tail = out.slice(-MAX_MSGS);
  while (tail[0] && tail[0].role !== "user") tail = tail.slice(1); // a cut mid-exchange would orphan tool results
  return tail;
}

/** The model's tool calls as ElevenLabs should see them: each one a site_action carrying the real name and arguments. */
export const wrapCalls = (calls: { id: string; name: string; arguments: string }[]) =>
  calls.map((c, index) => ({ index, id: c.id, type: "function" as const, function: { name: SITE_ACTION, arguments: JSON.stringify({ name: c.name, args: c.arguments }) } }));

/** One chat.completion.chunk as an SSE event, the format ElevenLabs reads from a custom LLM. */
export function chunk(model: string, delta: Record<string, unknown>, finish: string | null = null): string {
  return `data: ${JSON.stringify({ id: "rag", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

/** Credits and minutes from a post_call_transcription webhook body (metadata.cost is in credits), or null. */
export function callUsage(e: unknown): { conversationId: string; credits: number; seconds: number } | null {
  const x = e as { type?: string; data?: { conversation_id?: unknown; metadata?: { cost?: unknown; call_duration_secs?: unknown } } };
  if (x?.type !== "post_call_transcription" || typeof x.data?.conversation_id !== "string") return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  return { conversationId: x.data.conversation_id, credits: n(x.data.metadata?.cost), seconds: n(x.data.metadata?.call_duration_secs) };
}

/** A hex string for webhook tests and the agent script (HMAC-SHA256). */
export async function hmacHex(secret: string, msg: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await hmacKey(secret, ["sign"]), enc.encode(msg)));
}

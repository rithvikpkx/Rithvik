import { adminRequest, agentLimit } from "@/lib/agent-limit";
import { clientKey, peekRateLimit, rateLimit } from "@/lib/rate-limit";
import { getContent } from "@/lib/content";
import { allowedFor, codeReader, diagramVocab, githubRepos, songCount } from "@/lib/agent/allowed";
import { screenCalls, validateToolCall, type ToolCtx } from "@/lib/agent/tools";
import { WHITEBOARD_LIMIT } from "@/lib/agent/diagram";
import { XRAY_NAMES, clampMeter } from "@/lib/agent/xray";
import { LIVE_BACKEND_MODEL, LIVE_MODEL } from "@/lib/openai";
import { cleanTimeZone } from "@/lib/agent/context";
import { BUDGET_REFUSAL, BURST_REFUSAL, BURST_WINDOW_S, LID_BUCKET, SESSION_WINDOW_S, budgetChecks, budgetClass, isLiveId, type BudgetClass } from "@/lib/agent/voice-budget";
import { getPalettes } from "@/lib/designs/server";
import { getResumeText } from "@/lib/resume/sync";
import { isOwner } from "@/lib/track/owner";
import { forgetVisitor, rememberVisitor } from "@/lib/track/store";
import { visitorIdFromCookie } from "@/lib/track/schema";
import { readJsonObject } from "@/lib/json-body";

const PER_KEY = 120; // tool calls per IP per hour (a voice conversation makes a handful): the backstop under the budgets
const GLOBAL = 3000;

/** Counts one call of class `cls` against this conversation's budgets (lib/agent/voice-budget): the 10-second burst,
 *  per conversation, and the hourly IP cap for costly classes. `lid` is the registered live id, or null to key the
 *  stricter fallback by IP. Null when the call may run, else the reply the voice says. The admin is exempt. */
async function spend(req: Request, cls: BudgetClass, lid: string | null, ip: string): Promise<string | null> {
  if (await adminRequest(req)) return null;
  // one at a time, in budgetChecks' order: the RPC records each hit it allows, so a check beside a refusal would
  // spend budget on a call that never runs
  for (const c of budgetChecks(cls, lid !== null)) {
    const r = await rateLimit(c.bucket, c.keyBy === "session" && lid ? lid : ip, c.cap, c.global, c.windowS);
    if (r.ok) continue;
    console.info(`[voice] budget ${cls} refused (${c.bucket}, ${r.scope})`);
    if (r.status !== 429) return "Rejected: that isn't available right now. Answer in words.";
    if (c.windowS === BURST_WINDOW_S) return BURST_REFUSAL;
    return cls === "draw" ? WHITEBOARD_LIMIT : BUDGET_REFUSAL;
  }
  return null;
}

/** show_xray's inputs: the browser's meter, clamped to plain bounded numbers, and the model names from the server's own
 *  constants (never the model's or the browser's word), only while X-ray names them. */
const xrayCtx = (meter: unknown): Pick<ToolCtx, "meter" | "models"> =>
  ({ meter: clampMeter(meter), models: XRAY_NAMES ? { voice: LIVE_MODEL, backend: LIVE_BACKEND_MODEL } : null });

/** POST { name, arguments, timeZone?, lid?, meter? } -> { call, reply }: validates one voice-mode tool call through the same
 *  gate as /api/chat (names checked against published content, arguments rebuilt, calendar tools run here), counts it
 *  against the conversation's budget (`lid`, minted by /api/voice/live), and returns the validated call for the
 *  browser to carry out, plus the result text for the model. `call` is null when rejected; a spent budget is a 200
 *  with a reply, so the voice says it aloud. */
export async function POST(req: Request) {
  const body = await readJsonObject(req); // null for bad JSON and for `null`/array bodies: 400, not a TypeError 500
  if (!body || typeof body.name !== "string" || body.name.length > 64) return Response.json({ error: "Invalid request." }, { status: 400 });
  const args = typeof body.arguments === "string" ? body.arguments.slice(0, 40_000) : "{}";
  const ip = clientKey(req);
  const lid = isLiveId(body.lid) ? body.lid : null;

  const [limited, registered, content, palettes] = await Promise.all([
    agentLimit(req, "live-tool", ip, PER_KEY, GLOBAL),
    // a forged or expired id is simply not in the registry: it gets the stricter IP-keyed budgets
    lid ? peekRateLimit(LID_BUCKET, lid, 1, SESSION_WINDOW_S).then((r) => (r?.used ?? 0) > 0) : Promise.resolve(false),
    getContent(), getPalettes(),
  ]);
  if (!limited.ok) return Response.json({ call: null, reply: "Rejected: too many actions right now." }, { status: limited.status });

  const call = { id: "live", name: body.name, arguments: args };
  // only the code and whiteboard tools need his repo list (a GitHub round trip on a cold instance): the rest skip it
  const repoTool = body.name === "read_code" || body.name === "show_code" || body.name === "draw_diagram";
  const [songs, listed] = await Promise.all([songCount(), repoTool ? githubRepos(content) : null]);
  const allowed = allowedFor(content, palettes, songs, listed);
  // only a call that would run is counted: a malformed one gets its fix-it reason from screenCalls for free
  const cls = validateToolCall(call, allowed) ? budgetClass(body.name) : null;
  if (cls) {
    const refused = await spend(req, cls, registered ? lid : null, ip);
    if (refused) return Response.json({ call: null, reply: refused }, { headers: { "Cache-Control": "no-store" } });
  }

  const visitorId = isOwner(req) ? null : visitorIdFromCookie(req.headers.get("cookie"));
  const { kept, replies } = await screenCalls([call], allowed, new Date(), cleanTimeZone(body.timeZone),
    { immediate: true, live: true, ...codeReader(content, allowed.repos), ...diagramVocab(content, allowed.repos), ...xrayCtx(body.meter), resumeText: getResumeText, ...(visitorId ? { remember: (f: Record<string, string>) => rememberVisitor(visitorId, f), forget: () => forgetVisitor(visitorId) } : {}) });
  // in voice mode the visitor asked out loud, so screen actions happen at once (a meeting request still waits for a click)
  return Response.json({ call: kept[0] ?? null, reply: replies[0]?.content ?? "Rejected." }, { headers: { "Cache-Control": "no-store" } });
}

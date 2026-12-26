import { agentLimit } from "@/lib/agent-limit";
import { SECTION_IDS } from "@/lib/agent/tools";
import { getContent } from "@/lib/content";
import { DESIGNS } from "@/lib/designs/registry";
import { getPalettes } from "@/lib/designs/server";
import { readJsonObject, str } from "@/lib/json-body";
import { streamChat } from "@/lib/openai";
import { PLAY } from "@/lib/play/games";
import { clientKey, rateHeaders } from "@/lib/rate-limit";
import { plannerInput, plannerPrompt } from "@/lib/wingsuit/prompt";
import { parseStep, takeLines } from "@/lib/wingsuit/steps";

const MODEL = process.env.WINGSUIT_MODEL || "gpt-6-luna";
const PER_KEY = 90;  // plans per IP (IPv6 /64) per hour: a request takes one to three
const GLOBAL = 1500; // everyone per hour: a plan costs a fraction of a cent
const MAX_GOAL = 500, MAX_CONTROLS = 14_000, MAX_WORDS = 9000, MAX_TOKENS = 700;

/** Printable text only, capped: all of it comes from the visitor's browser. */
const clean = (v: unknown, max: number) => str(v).replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g, " ").slice(0, max);

/** POST { goal, controls, scene, words?, done? } -> text/plain, one step per line as the model writes them. The reply is only ever
 *  valid steps (lib/wingsuit/steps), so this can't be used as a free chat model; the page checks each again before acting. */
export async function POST(req: Request) {
  const body = await readJsonObject(req), goal = clean(body?.goal, MAX_GOAL).trim();
  if (!body || !goal) return Response.json({ error: "Invalid request." }, { status: 400 });
  const [limited, content, palettes] = await Promise.all([agentLimit(req, "wingsuit", clientKey(req), PER_KEY, GLOBAL), getContent(), getPalettes()]);
  if (!limited.ok) return Response.json({ error: "Too many requests." }, { status: limited.status, headers: { "Retry-After": String(limited.retryAfter), ...rateHeaders(limited.info) } });

  const system = plannerPrompt({
    projects: content.projects.map((p) => ({ id: p.slug, name: p.title })),
    looks: [...DESIGNS.map((d) => ({ id: d.id, name: `${d.name}: ${d.mood}${d.dark ? ", dark" : ""}` })), ...palettes.map((t) => ({ id: t.slug, name: t.name }))],
    toys: PLAY.map((p) => ({ id: p.id, name: p.name })),
    sections: SECTION_IDS,
  });
  const done = (Array.isArray(body.done) ? body.done : []).slice(-24).map((d) => clean(d, 200));
  const input = plannerInput({ goal, controls: clean(body.controls, MAX_CONTROLS), scene: clean(body.scene, 400), words: clean(body.words, MAX_WORDS), done });
  let events: Awaited<ReturnType<typeof streamChat>>;
  try {
    events = await streamChat({ model: MODEL, messages: [{ role: "system", content: system }, { role: "user", content: input }], maxTokens: MAX_TOKENS, reasoningEffort: "none", temperature: 0, cacheKey: "wingsuit", signal: req.signal, feature: "wingsuit" });
  } catch (e) {
    if (!req.signal.aborted) console.error("[wingsuit] plan failed:", e instanceof Error ? e.message.slice(0, 200) : e);
    return Response.json({ error: "Planner unavailable." }, { status: 502 });
  }
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    async start(out) {
      let buf = "";
      const send = (lines: string[]) => { for (const l of lines) if (parseStep(l)) out.enqueue(enc.encode(`${l.trim()}\n`)); else if (l.trim()) console.warn("[wingsuit] not a step:", l.slice(0, 200)); };
      try {
        for await (const e of events) if ("text" in e) { const t = takeLines(buf + e.text); buf = t.rest; send(t.lines); }
        send([buf]);
      } catch (e) { if (!req.signal.aborted) console.error("[wingsuit] plan broke off:", e instanceof Error ? e.message.slice(0, 200) : e); }
      try { out.close(); } catch { /* the visitor left */ }
    },
  }), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...rateHeaders(limited.info) } });
}

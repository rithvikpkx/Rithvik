import { after } from "next/server";
import { isAdmin } from "@/app/admin/auth-helper";
import { questions } from "@/lib/handbook";
import { readDocs } from "@/lib/handbook-db";
import { MAX_QUESTIONS, interviewerPrompt } from "@/lib/handbook-interview";
import { LIVE_MODEL } from "@/lib/openai";
import { recordUsage } from "@/lib/usage/record";
import { noteLive } from "@/lib/voice-close";
import { clampRate, paceOf, pickVoice } from "@/lib/voice";

const MAX_SDP = 20_000; // a browser offer is ~3-6 KB
const IDLE_S = 60;      // the longest GPT-Live allows before it rests: an interviewee may think in silence

/** POST { sdp, keys, who, each, voice, rate } -> { sdp, idleS }: starts a mock interview, owner only. The same exchange
 *  as /api/voice/live (the browser's WebRTC offer for GPT-Live's answer), with the interviewer's brief instead of RAG's
 *  and no tools: the page names questions, and their text comes from the database. */
export async function POST(req: Request) {
  if (!(await isAdmin())) return Response.json({ error: "Sign in again to start an interview." }, { status: 401 });
  if (!process.env.OPENAI_API_KEY) return Response.json({ error: "Voice is not configured." }, { status: 503 });
  let b: { sdp?: unknown; keys?: unknown; who?: unknown; each?: unknown; voice?: unknown; rate?: unknown } | null;
  try { b = (await req.json()) as typeof b; } catch { b = null; }
  if (typeof b?.sdp !== "string" || !b.sdp.startsWith("v=0") || b.sdp.length > MAX_SDP || !Array.isArray(b.keys)) return Response.json({ error: "Invalid request." }, { status: 400 });
  const bank = questions(await readDocs()), list = b.keys.slice(0, MAX_QUESTIONS).flatMap((k) => bank.find((q) => q.key === k) ?? []);
  if (!list.length) return Response.json({ error: "Those questions changed. Reload the page." }, { status: 409 });
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/live/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        session: {
          model: LIVE_MODEL,
          instructions: interviewerPrompt({ who: b.who, each: b.each === true, pace: paceOf(clampRate(b.rate)), questions: list }),
          audio: { output: { voice: pickVoice(b.voice) } },
          idle_timeout_s: IDLE_S, // no wake policy: the interviewer speaks first
        },
        transport: { type: "webrtc", sdp: b.sdp },
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch { return Response.json({ error: "Voice mode timed out." }, { status: 504 }); }
  const data = (await res.json().catch(() => ({}))) as { session?: { id?: string }; transport?: { sdp?: string }; error?: { message?: string } };
  void recordUsage({ provider: "openai", feature: "interview", model: LIVE_MODEL, ok: res.ok && !!data.transport?.sdp });
  if (!res.ok || !data.transport?.sdp) {
    console.error("[handbook] interview failed to start:", res.status, data.error?.message?.slice(0, 200));
    return Response.json({ error: "The interview could not start." }, { status: 502 });
  }
  after(() => noteLive(data.session?.id));
  return Response.json({ sdp: data.transport.sdp, idleS: IDLE_S }, { headers: { "Cache-Control": "no-store" } });
}

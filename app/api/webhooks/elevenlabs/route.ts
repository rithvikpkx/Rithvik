import { recordUsage } from "@/lib/usage/record";
import { ELEVEN_TTS_MODEL } from "@/lib/tts";
import { callUsage, verifyWebhook } from "@/lib/voice-eleven";

/** POST: ElevenLabs' post-call webhook (HMAC-signed with ELEVENLABS_WEBHOOK_SECRET). Records each voice-mode
 *  conversation's length and the credits it cost as one api_usage row, keyed by the conversation id so a redelivery
 *  never counts twice. The transcript in the body is not stored. Any other event is acknowledged and ignored. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!(await verifyWebhook(raw, req.headers.get("elevenlabs-signature"), process.env.ELEVENLABS_WEBHOOK_SECRET ?? ""))) {
    return Response.json({ error: "Invalid signature." }, { status: 401 });
  }
  let u: ReturnType<typeof callUsage> = null;
  try { u = callUsage(JSON.parse(raw)); } catch { /* not JSON: nothing to record */ }
  if (u) await recordUsage({ provider: "elevenlabs", feature: "voice", model: ELEVEN_TTS_MODEL, audioMs: u.seconds * 1000, credits: u.credits, ref: u.conversationId });
  return Response.json({ ok: true });
}

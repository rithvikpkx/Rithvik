import "server-only";
import { STYLES, ttsVoice, type StyleId, type VoiceId } from "@/lib/voice";
import { recordUsage } from "@/lib/usage/record";

export const TTS_MODEL = process.env.VOICE_TTS_MODEL || "gpt-4o-mini-tts-2025-12-15"; // the snapshot that carries marin and cedar

/** Asks OpenAI's speech model for an mp3 of `input` in an allow-listed voice (one the model accepts: ttsVoice) and
 *  style. It has no speed setting: the player applies the visitor's. Returns the raw response (the caller streams or
 *  buffers the body and checks `ok`); rejects on a network error or after `timeoutMs`. */
export async function synthesize(input: string, voice: VoiceId, style: StyleId, timeoutMs = 30_000, feature = "read-aloud"): Promise<Response> {
  const t0 = Date.now();
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: TTS_MODEL, voice: ttsVoice(voice), input, response_format: "mp3", instructions: STYLES[style] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  // no usage block comes back: characters are the exact unit (the OpenAI Costs API has the $)
  void recordUsage({ provider: "openai", feature, model: TTS_MODEL, chars: input.length, ok: res.ok, latencyMs: Date.now() - t0 });
  return res;
}

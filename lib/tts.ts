import "server-only";
import { STYLES, type StyleId, type VoiceId } from "@/lib/voice";
import { recordUsage } from "@/lib/usage/record";

/** The speech model; the snapshot that carries marin and cedar. */
export const TTS_MODEL = process.env.VOICE_TTS_MODEL || "gpt-4o-mini-tts-2025-12-15";

/** Asks OpenAI's speech endpoint for an mp3 of `input` in a TTS-capable voice (`ttsVoice()` in lib/voice) and an allow-listed style. Returns the raw response
 *  (the caller streams or buffers the body and checks `ok`); rejects on a network error or after `timeoutMs`. */
export async function synthesize(input: string, voice: VoiceId, style: StyleId, timeoutMs = 30_000, feature = "read-aloud"): Promise<Response> {
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: TTS_MODEL, voice, input, response_format: "mp3", instructions: STYLES[style] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  // the speech endpoint returns audio with no usage block: characters are the exact unit, the Costs API has the $
  void recordUsage({ provider: "openai", feature, model: TTS_MODEL, chars: input.length, ok: res.ok });
  return res;
}

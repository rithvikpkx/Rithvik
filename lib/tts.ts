import "server-only";
import { STYLES, elevenTune, openaiVoice, voiceOf, type StyleId, type VoiceId } from "@/lib/voice";
import { recordUsage } from "@/lib/usage/record";

/** Which provider speaks: `VOICE_PROVIDER=elevenlabs` (with ELEVENLABS_API_KEY set) uses ElevenLabs, anything else
 *  OpenAI, which stays the fallback. Read-aloud, the invite clip and voice mode all follow it. */
export const VOICE_PROVIDER: "openai" | "elevenlabs" = process.env.VOICE_PROVIDER === "elevenlabs" && process.env.ELEVENLABS_API_KEY ? "elevenlabs" : "openai";
/** True when the active provider's key is set. */
export const voiceConfigured = (): boolean => !!(VOICE_PROVIDER === "elevenlabs" ? process.env.ELEVENLABS_API_KEY : process.env.OPENAI_API_KEY);

/** The speech model: ElevenLabs Eleven v4 Turbo, or OpenAI's speech snapshot that carries marin and cedar. */
export const TTS_MODEL = VOICE_PROVIDER === "elevenlabs" ? process.env.ELEVEN_TTS_MODEL || "eleven_v4_turbo" : process.env.VOICE_TTS_MODEL || "gpt-4o-mini-tts-2025-12-15";

/** Asks the active provider for an mp3 of `input` in an allow-listed voice and style. ElevenLabs gets the voice's
 *  settings and native `speed` (0.7-1.2, see splitRate); OpenAI ignores speed (the player applies it). Returns the raw
 *  response (the caller streams or buffers the body and checks `ok`); rejects on a network error or after `timeoutMs`. */
export async function synthesize(input: string, voice: VoiceId, style: StyleId, timeoutMs = 30_000, feature = "read-aloud", speed = 1): Promise<Response> {
  const t0 = Date.now();
  const res = VOICE_PROVIDER === "elevenlabs"
    ? await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceOf(voice).el}/stream?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify({ text: input, model_id: TTS_MODEL, voice_settings: { ...elevenTune(voice, style), speed } }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    : await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: TTS_MODEL, voice: openaiVoice(voice), input, response_format: "mp3", instructions: STYLES[style] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  // neither returns a usage block: characters are the exact unit (ElevenLabs bills credits per character; the
  // subscription read in lib/usage/billing has the exact credits, the OpenAI Costs API the $)
  void recordUsage({ provider: VOICE_PROVIDER, feature, model: TTS_MODEL, chars: input.length, ok: res.ok, latencyMs: Date.now() - t0 });
  return res;
}

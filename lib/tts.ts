import "server-only";
import { STYLES, elevenTune, isEleven, ttsVoice, voiceOf, type StyleId, type VoiceId } from "@/lib/voice";
import { recordUsage } from "@/lib/usage/record";

/** ElevenLabs is on when `VOICE_PROVIDER=elevenlabs` and ELEVENLABS_API_KEY is set: its voices are then offered next to
 *  OpenAI's, and each pick is spoken by its own provider. Off, an ElevenLabs pick speaks in its OpenAI fallback. */
export const ELEVEN_ON = process.env.VOICE_PROVIDER === "elevenlabs" && !!process.env.ELEVENLABS_API_KEY;
/** Which provider speaks a pick here. */
export const providerOf = (voice: VoiceId): "openai" | "elevenlabs" => (ELEVEN_ON && isEleven(voice) ? "elevenlabs" : "openai");

export const ELEVEN_TTS_MODEL = process.env.ELEVEN_TTS_MODEL || "eleven_v4_turbo";
export const OPENAI_TTS_MODEL = process.env.VOICE_TTS_MODEL || "gpt-4o-mini-tts-2025-12-15"; // the snapshot that carries marin and cedar
/** The speech model a pick is read aloud with. */
export const ttsModel = (voice: VoiceId): string => (providerOf(voice) === "elevenlabs" ? ELEVEN_TTS_MODEL : OPENAI_TTS_MODEL);
/** True when the key for that pick's provider is set. */
export const voiceConfigured = (voice: VoiceId): boolean => !!(providerOf(voice) === "elevenlabs" ? process.env.ELEVENLABS_API_KEY : process.env.OPENAI_API_KEY);

/** Asks the pick's provider for an mp3 of `input` in an allow-listed voice and style. ElevenLabs gets the voice's
 *  settings and native `speed` (0.7-1.2, see splitRate); OpenAI gets a voice its speech model accepts (ttsVoice) and
 *  ignores speed (the player applies it). Returns the raw response (the caller streams or buffers the body and checks
 *  `ok`); rejects on a network error or after `timeoutMs`. */
export async function synthesize(input: string, voice: VoiceId, style: StyleId, timeoutMs = 30_000, feature = "read-aloud", speed = 1): Promise<Response> {
  const t0 = Date.now(), provider = providerOf(voice), model = ttsModel(voice);
  const res = provider === "elevenlabs"
    ? await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceOf(voice).el}/stream?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify({ text: input, model_id: model, voice_settings: { ...elevenTune(voice, style), speed } }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    : await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, voice: ttsVoice(voice), input, response_format: "mp3", instructions: STYLES[style] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  // neither returns a usage block: characters are the exact unit (ElevenLabs bills credits per character; the
  // subscription read in lib/usage/billing has the exact credits, the OpenAI Costs API the $)
  void recordUsage({ provider, feature, model, chars: input.length, ok: res.ok, latencyMs: Date.now() - t0 });
  return res;
}

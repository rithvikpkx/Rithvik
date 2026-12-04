// Renders the voice settings card's preview line once per voice into public/voice-previews/<id>.mp3 (committed), each on
// its own provider and model, so the ▶ button plays a static file instead of calling /api/speak. Run it again (with
// --force) only when PREVIEW_TEXT, a voice, its settings or a model changes. Records the run's usage in api_usage.
//
//   node --experimental-strip-types --env-file=<.env.local> scripts/voice-previews.ts [--force]
//
// Env: OPENAI_API_KEY, ELEVENLABS_API_KEY, and (for the usage rows) NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.
import { mkdir, writeFile, access } from "node:fs/promises";
import { PREVIEW_TEXT, STYLES, VOICES, elevenTune, ttsVoice, voiceOf } from "../lib/voice.ts";

// the same models lib/tts.ts uses (it is server-only, so it can't be imported here)
const ELEVEN_MODEL = process.env.ELEVEN_TTS_MODEL || "eleven_v4_turbo";
const OPENAI_MODEL = process.env.VOICE_TTS_MODEL || "gpt-4o-mini-tts-2025-12-15";
const OUT = new URL("../public/voice-previews/", import.meta.url);
const force = process.argv.includes("--force");

/** One clip as mp3 bytes, at native speed and the upbeat style (the player applies the visitor's speed). */
async function render(id: string): Promise<{ bytes: Buffer; provider: string; model: string }> {
  const v = voiceOf(id);
  const res = v.provider === "elevenlabs"
    ? await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v.el}?output_format=mp3_44100_64`, {
      method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify({ text: PREVIEW_TEXT, model_id: ELEVEN_MODEL, voice_settings: { ...elevenTune(id, "upbeat"), speed: 1 } }),
    })
    : await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: OPENAI_MODEL, voice: ttsVoice(id), input: PREVIEW_TEXT, response_format: "mp3", instructions: STYLES.upbeat }),
    });
  if (!res.ok) throw new Error(`${id}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return { bytes: Buffer.from(await res.arrayBuffer()), provider: v.provider, model: v.provider === "elevenlabs" ? ELEVEN_MODEL : OPENAI_MODEL };
}

/** Writes the run's usage rows (one per clip, flagged as the owner's), like recordUsage would. */
async function record(rows: { provider: string; model: string }[]) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !rows.length) return;
  const res = await fetch(`${url}/rest/v1/api_usage`, {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(rows.map((r) => ({ provider: r.provider, feature: "voice-preview", model: r.model, chars: PREVIEW_TEXT.length, ok: true, owner: true }))),
  });
  if (!res.ok) console.warn("usage not recorded:", res.status, (await res.text()).slice(0, 200));
}

await mkdir(OUT, { recursive: true });
const made: { provider: string; model: string }[] = [];
for (const v of VOICES) {
  const file = new URL(`${v.id}.mp3`, OUT);
  if (!force && await access(file).then(() => true, () => false)) continue;
  const clip = await render(v.id);
  await writeFile(file, clip.bytes);
  made.push(clip);
  console.log(`${v.id.padEnd(9)} ${clip.provider.padEnd(10)} ${(clip.bytes.length / 1024).toFixed(0)} KB`);
}
await record(made);
console.log(`${made.length} clips rendered, ${VOICES.length - made.length} kept`);

import "server-only";
import { unstable_cache } from "next/cache";
import { STYLES, VOICES, pickStyle, type StyleId } from "@/lib/voice";
import { TTS_MODEL } from "@/lib/tts";

/* TEMPORARY, preview-only: renders a fixed sample line in every voice x style x accent so the owner can prune voices.
 * Never meant for main. The inputs are allow-listed and every clip is cached, so the whole set costs one synthesis per
 * combination (8 voices x 3 styles x 5 accents = 120 short clips, about $0.20 in total). */

const LINE = "Hi, I'm RAG, Rithvik's agent. Ask me about his projects, his research, or what he's building next.";
const ACCENTS = {
  american: "a General American accent",
  british: "a standard British (London) accent",
  indian: "an Indian English accent",
  australian: "an Australian accent",
  irish: "an Irish accent",
} as const;
type AccentId = keyof typeof ACCENTS;

/** One clip as base64 mp3; throws on failure so the data cache never stores an error. */
async function render(voice: string, style: StyleId, accent: AccentId): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: TTS_MODEL, voice, input: LINE, response_format: "mp3", instructions: `${STYLES[style]} Speak with ${ACCENTS[accent]}.` }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`speech ${res.status}`);
  return Buffer.from(await res.arrayBuffer()).toString("base64");
}

/** The same clip, cached across requests and deployments (key = everything that shapes the audio). */
const clip = (voice: string, style: StyleId, accent: AccentId) =>
  unstable_cache(() => render(voice, style, accent), ["voice-sample", TTS_MODEL, voice, style, accent, LINE])();

/** GET ?voice=<id> -> { line, voice, clips: [{ style, accent, b64 | error }] } for that voice's 15 combinations.
 *  Off in production; only allow-listed voices. */
export async function GET(req: Request) {
  if (process.env.VERCEL_ENV === "production" || !process.env.OPENAI_API_KEY) return Response.json({ error: "Not available." }, { status: 404 });
  const voice = new URL(req.url).searchParams.get("voice");
  if (!VOICES.some((v) => v.id === voice)) return Response.json({ error: "Unknown voice." }, { status: 400 });
  const combos = (Object.keys(STYLES) as StyleId[]).flatMap((s) => (Object.keys(ACCENTS) as AccentId[]).map((a) => [pickStyle(s), a] as const));
  const clips = await Promise.all(combos.map(async ([style, accent]) => {
    try { return { style, accent, b64: await clip(voice!, style, accent) }; } catch (e) { return { style, accent, error: (e as Error).message }; }
  }));
  return Response.json({ line: LINE, voice, model: TTS_MODEL, clips }, { headers: { "Cache-Control": "no-store" } });
}

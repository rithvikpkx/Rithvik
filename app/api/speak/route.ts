import { agentLimit } from "@/lib/agent-limit";
import { clientKey } from "@/lib/rate-limit";
import { MAX_SPEAK_CHARS, pickStyle, pickVoice, speakable, splitRate } from "@/lib/voice";
import { providerOf, synthesize, voiceConfigured } from "@/lib/tts";

const PER_KEY = 20;      // spoken replies per IP (IPv6: per /64) per hour
const GLOBAL = 300;      // all visitors per hour

/** POST { text, voice?, style?, rate? } -> streamed mp3, with `X-Speech-Speed`: the native speed it was spoken at (the
 *  player makes up the rest of the visitor's rate with playbackRate). Voice and style are allow-listed ids, never free text. The text is cleaned of markdown/URLs/footnotes here (the server is the
 *  gate), rate-limited before the spend, and the audio is piped through without buffering. */
export async function POST(req: Request) {
    let text: unknown, voice: unknown, style: unknown, rate: unknown;
  try { ({ text, voice, style, rate } = (await req.json()) as { text?: unknown; voice?: unknown; style?: unknown; rate?: unknown }); } catch { return Response.json({ error: "Invalid request." }, { status: 400 }); }
  if (typeof text !== "string" || !text.trim()) return Response.json({ error: "No text." }, { status: 400 });
  if (text.length > MAX_SPEAK_CHARS) return Response.json({ error: "Text is too long." }, { status: 413 });
  const input = speakable(text);
  if (!input) return Response.json({ error: "Nothing to speak." }, { status: 400 });

  const limited = await agentLimit(req, "tts", clientKey(req), PER_KEY, GLOBAL);
  if (!limited.ok) {
    return Response.json({ error: limited.status === 429 ? "Too many voice requests. Try again later." : "Voice is unavailable right now." },
      { status: limited.status, headers: { "Retry-After": String(limited.retryAfter) } });
  }

  const pick = pickVoice(voice);
  if (!voiceConfigured(pick)) return Response.json({ error: "Voice is not configured." }, { status: 503 });
  const speed = providerOf(pick) === "elevenlabs" ? splitRate(rate).speed : 1; // OpenAI has no speed: all of it is playbackRate
  let res: Response;
  try {
    res = await synthesize(input, pick, pickStyle(style), 30_000, "read-aloud", speed);
  } catch {
    return Response.json({ error: "Speech timed out." }, { status: 504 });
  }
  if (!res.ok || !res.body) {
    console.error("[voice] speak failed:", res.status, (await res.text()).slice(0, 200));
    return Response.json({ error: "Speech failed." }, { status: 502 });
  }
  return new Response(res.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store", "X-Speech-Speed": String(speed) } });
}

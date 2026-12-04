import { unstable_cache } from "next/cache";
import { INVITE } from "@/lib/voice";
import { synthesize, ttsModel, voiceConfigured } from "@/lib/tts";

/** GET /api/voice/invite?v=<INVITE.v> -> the voice-mode invite clip (mp3). The line never changes per visitor, so it is
 *  synthesized ONCE per version and then served from cache:
 *  1. Next's data cache (`unstable_cache`, no time revalidation) keeps the mp3 as base64 across requests, instances and
 *     deployments; failures throw inside it, so a failure is never cached.
 *  2. The success response is `immutable` for a year at the browser and the CDN, so repeat plays and later visitors are
 *     served without invoking this function at all. A new line gets a new `v`, hence a new URL and a new cache key.
 *  3. Failures answer 503 `no-store` and back off: no new TTS attempt from this instance for BACKOFF_MS.
 *  No per-visitor rate limit: a visitor can't make this spend (the text is fixed, a cache hit costs nothing, and a miss
 *  is bounded by the backoff), and checking the limiter would add a database round trip to every cache hit. */

const BACKOFF_MS = 5 * 60_000;
const MAX_BYTES = 512 * 1024; // a ~6 s line is well under 100 KB of mp3; anything far bigger is not our clip
const IMMUTABLE = "public, max-age=31536000, s-maxage=31536000, immutable";

let failedAt = 0; // last failed synthesis in this instance
let clip: Uint8Array<ArrayBuffer> | null = null; // the decoded mp3, kept per instance so warm hits skip the cache read
let pending: Promise<Uint8Array<ArrayBuffer>> | null = null; // one cache read / synthesis at a time per instance

/** Synthesizes the invite line and returns it as base64 (the data cache stores JSON). Throws on any failure, so
 *  `unstable_cache` stores nothing, and starts the backoff. */
async function generate(): Promise<string> {
  if (!voiceConfigured(INVITE.voice)) throw new Error("the voice provider's key is not set");
  if (Date.now() - failedAt < BACKOFF_MS) throw new Error("backing off after a failure");
  try {
    const res = await synthesize(INVITE.text, INVITE.voice, INVITE.style, 30_000, "invite");
    if (!res.ok) throw new Error(`speech ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) throw new Error(`unexpected clip size ${buf.length}`);
    return buf.toString("base64");
  } catch (err) {
    failedAt = Date.now();
    console.error("[voice] invite clip failed:", (err as Error).message);
    throw err;
  }
}

// The key names everything that shapes the audio, so a new line, voice, style or model (hence provider) never reuses an old clip.
const cached = unstable_cache(generate, ["voice-invite", INVITE.v, ttsModel(INVITE.voice)], { revalidate: false });

/** The clip's bytes: from memory, else the data cache, else one synthesis (concurrent requests share the attempt). */
function loadClip(): Promise<Uint8Array<ArrayBuffer>> {
  if (clip) return Promise.resolve(clip);
  pending ??= cached()
    .then((b64) => (clip = new Uint8Array(Buffer.from(b64, "base64"))))
    .finally(() => { pending = null; });
  return pending;
}

/** Serves the clip, immutable when the request names the current version (a stale or missing `v`, e.g. a page from an
 *  older deployment, still gets audio, but only briefly cached, so its URL never pins the wrong line). */
export async function GET(req: Request) {
  const current = new URL(req.url).searchParams.get("v") === INVITE.v; // reading the request also keeps this route dynamic
  let body: Uint8Array<ArrayBuffer>;
  try {
    body = await loadClip();
  } catch {
    return Response.json({ error: "The voice clip is unavailable right now." },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": String(BACKOFF_MS / 1000) } });
  }
  return new Response(body, {
    headers: { "Content-Type": "audio/mpeg", "Content-Length": String(body.byteLength), "Cache-Control": current ? IMMUTABLE : "public, max-age=300" },
  });
}

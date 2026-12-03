import { clientKey, peekRateLimit, rateHeaders } from "@/lib/rate-limit";
import { CHAT_PER_KEY, LIVE_PER_KEY, adminRequest } from "@/lib/agent-limit";
import { isOwner } from "@/lib/track/owner";
import { hasMemory } from "@/lib/track/store";
import { visitorIdFromCookie } from "@/lib/track/schema";

/** The visitor's current windows (per IP key), read without spending a request: typed chat and voice mode, plus whether
 *  this browser has a conversation memory (`memory`, for the "memory on · forget" chip). Feeds /usage and the status
 *  bar. The signed-in admin has no limits (`admin: true`, no windows) and no memory. */
export async function GET(req: Request) {
  if (await adminRequest(req)) return Response.json({ admin: true }, { headers: { "Cache-Control": "no-store" } });
  const key = clientKey(req);
  const visitorId = isOwner(req) ? null : visitorIdFromCookie(req.headers.get("cookie"));
  const [info, voice, memory] = await Promise.all([peekRateLimit("chat", key, CHAT_PER_KEY), peekRateLimit("live", key, LIVE_PER_KEY), hasMemory(visitorId)]);
  if (!info) return Response.json({ error: "Usage unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return Response.json({ ...info, voice, memory }, { headers: { "Cache-Control": "no-store", ...rateHeaders(info) } });
}

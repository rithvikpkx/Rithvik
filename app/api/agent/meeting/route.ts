import { after } from "next/server";
import { sendMeetingRequest } from "@/lib/agent/meeting";
import { identifyFromRequest } from "@/lib/track/store";
import { clientKey } from "@/lib/rate-limit";
import { readJsonObject } from "@/lib/json-body";

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** POST: sends a meeting request the visitor just confirmed on the agent's card. Validation and the
 *  3/hr rate limit live in sendMeetingRequest; this only unpacks the body and maps the result to a status. */
export async function POST(req: Request) {
  const b = await readJsonObject(req); // null for bad JSON and for `null`/array bodies
  if (!b) return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const r = await sendMeetingRequest({
    name: str(b.name) ?? "", email: str(b.email) ?? "", company: str(b.company), role: str(b.role), timeZone: str(b.timeZone), notes: str(b.notes),
    times: Array.isArray(b.times) ? b.times.filter((t): t is string => typeof t === "string") : [],
    sessionId: str(b.sessionId) ?? "",
    key: clientKey(req),
  });
  if (r.ok) {
    // Attach this visitor's whole browsing history to the person who just asked for a meeting.
    after(() => identifyFromRequest(req, { email: str(b.email) ?? "", name: str(b.name), company: str(b.company) }));
    return Response.json({ ok: true });
  }
  // A limiter outage is 503 and a provider failure 502, not "too many requests"; no status means the input was bad.
  return Response.json({ ok: false, error: r.error }, { status: r.status ?? 400, ...(r.retryAfter ? { headers: { "Retry-After": String(r.retryAfter) } } : {}) });
}

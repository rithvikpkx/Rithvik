import { agentLimit } from "@/lib/agent-limit";
import { clientKey } from "@/lib/rate-limit";
import { isOwner } from "@/lib/track/owner";
import { forgetVisitor } from "@/lib/track/store";
import { visitorIdFromCookie } from "@/lib/track/schema";

const PER_KEY = 10; // forgets per IP per hour: a person needs one
const GLOBAL = 500;

/** POST (no body) -> { forgotten }: "forget me" from /forget, the status-line chip and the /privacy button. Acts only on
 *  the browser's own `rv_id` cookie (SameSite=Lax, so another site can't post here with it), so nobody can erase anyone
 *  else; the owner's browser has no memory to erase.
 *  `forgotten` is false when there was no visitor record (nothing to forget). */
export async function POST(req: Request) {
  // belt and braces for browsers that ignore SameSite: another site's form or fetch never gets to erase anything
  if (req.headers.get("sec-fetch-site") === "cross-site") return Response.json({ error: "Forbidden." }, { status: 403 });
  const limited = await agentLimit(req, "forget", clientKey(req), PER_KEY, GLOBAL);
  if (!limited.ok) return Response.json({ error: "Too many requests." }, { status: limited.status, headers: { "Retry-After": String(limited.retryAfter) } });
  const visitorId = isOwner(req) ? null : visitorIdFromCookie(req.headers.get("cookie"));
  return Response.json({ forgotten: await forgetVisitor(visitorId) }, { headers: { "Cache-Control": "no-store" } });
}

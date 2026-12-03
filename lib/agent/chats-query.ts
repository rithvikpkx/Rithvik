import "server-only";
import { adminClient } from "@/lib/supabase-server";
import { OWNER_DAY_TZ, chunks, dayAfter, dayStart, escapeLike, isShareable, type Filters, type MessageRow, type SessionRow } from "./chats";
import { isShareLive, isShareToken, isUuid } from "./obs";

export const LIST_LIMIT = 200;
const ID_CHUNK = 150; // uuids per `in()` filter: ~5.5 KB of URL, well under PostgREST's limits
const MAX_SEARCH_IDS = 500; // newest matching sessions considered by a search (bounds the chunked fan-out)
const PAGE = 1000; // Supabase's default max rows per response
const MAX_TURN_ROWS = 20_000; // runaway guard for the paged turn read (200 sessions x 100 turns)

export type SessionSummary = SessionRow & { turns: number; preview: string };

/** Sessions matching the filters, newest first, each with its visitor-turn count and first question.
 *  Text search finds sessions through their messages (ilike, wildcards escaped). Capped at LIST_LIMIT. */
export async function listSessions(f: Filters): Promise<SessionSummary[]> {
  const db = adminClient();
  let ids: string[] | null = null;
  if (f.q) {
    const { data, error } = await db
      .from("agent_messages").select("session_id").ilike("content", `%${escapeLike(f.q)}%`)
      .order("created_at", { ascending: false }).limit(1000); // newest matches first, so the cap drops the oldest
    if (error) throw error;
    ids = [...new Set((data ?? []).map((r) => r.session_id as string))].slice(0, MAX_SEARCH_IDS);
    if (ids.length === 0) return [];
  }
  const tz = OWNER_DAY_TZ; // the filter's days are the owner's days, not UTC's
  /** One page of sessions, optionally limited to some ids; filters as in the form. */
  const query = (only: string[] | null) => {
    let qb = db.from("agent_sessions").select("*").order("created_at", { ascending: false }).limit(LIST_LIMIT);
    if (only) qb = qb.in("id", only);
    if (f.email) qb = qb.not("visitor_email", "is", null);
    if (f.followUp) qb = qb.eq("follow_up", true);
    if (f.from) qb = qb.gte("created_at", dayStart(f.from, tz));
    if (f.to) qb = qb.lt("created_at", dayAfter(f.to, tz));
    return qb;
  };
  // A search keeps up to 500 sessions; `in()` travels in the URL, so 500 uuids (~18 KB) in one filter risk overflowing it.
  // Each chunk returns its newest LIST_LIMIT, and the merge keeps the newest LIST_LIMIT overall.
  const pages = await Promise.all((ids ? chunks(ids, ID_CHUNK) : [null]).map((c) => query(c)));
  const failed = pages.find((p) => p.error);
  if (failed?.error) throw failed.error;
  const sessions = pages.flatMap((p) => (p.data ?? []) as SessionRow[])
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, LIST_LIMIT);
  if (!sessions.length) return [];

  // Supabase caps a response at 1000 rows, so an ascending read silently dropped the newest sessions' turns: read
  // newest-first in pages until a short page, then reverse into chronological order.
  const users: { session_id: string; content: string }[] = [];
  const sessionIds = sessions.map((s) => s.id);
  for (let from = 0; from < MAX_TURN_ROWS; from += PAGE) {
    const { data, error: e2 } = await db
      .from("agent_messages").select("session_id, content")
      .eq("role", "user").in("session_id", sessionIds)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    if (e2) throw e2;
    users.push(...((data ?? []) as { session_id: string; content: string }[]));
    if (!data || data.length < PAGE) break;
  }
  users.reverse();
  const turns = new Map<string, { n: number; first: string }>();
  for (const m of users) {
    const t = turns.get(m.session_id) ?? { n: 0, first: m.content as string };
    t.n += 1;
    turns.set(m.session_id, t);
  }
  return (sessions as SessionRow[]).map((s) => ({ ...s, turns: turns.get(s.id)?.n ?? 0, preview: turns.get(s.id)?.first ?? "" }));
}

/** One session and its full transcript, or null for an unknown or malformed id. */
export async function getSession(id: string): Promise<{ session: SessionRow; messages: MessageRow[] } | null> {
  if (!isUuid(id)) return null;
  const db = adminClient();
  const { data: session } = await db.from("agent_sessions").select("*").eq("id", id).maybeSingle();
  if (!session) return null;
  const { data: messages, error } = await db
    .from("agent_messages").select("*").eq("session_id", id).order("created_at").order("id");
  if (error) throw error;
  return { session: session as SessionRow, messages: (messages ?? []) as MessageRow[] };
}

/** The transcript behind a share token, or null when the token is malformed, unknown or expired.
 *  Only user and assistant rows, only the columns the public view renders. Voice-mode agent rows are left out: the
 *  realtime audio runs browser to OpenAI, so the server never sees what the voice agent said and /api/voice/log stores
 *  whatever the browser reports. Publishing that under "Agent" on rithvik.ai would let anyone put words in its mouth. */
export async function getSharedTranscript(token: string): Promise<{ role: "user" | "assistant"; content: string; model: string | null }[] | null> {
  if (!isShareToken(token)) return null;
  const db = adminClient();
  const { data: s } = await db.from("agent_sessions").select("id, share_expires_at").eq("share_token", token).maybeSingle();
  if (!s || !isShareLive(s.share_expires_at as string | null)) return null;
  const { data, error } = await db
    .from("agent_messages").select("role, content, model").eq("session_id", s.id).in("role", ["user", "assistant"]).order("created_at").order("id");
  if (error) throw error;
  return ((data ?? []) as { role: "user" | "assistant"; content: string; model: string | null }[]).filter(isShareable);
}

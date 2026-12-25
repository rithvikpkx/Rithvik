import "server-only";
import { adminClient } from "@/lib/supabase-server";
import { AUX_MODEL, complete } from "@/lib/openai";
import { getContent } from "@/lib/content";
import { getPalettes } from "@/lib/designs/server";
import { allowedFor } from "@/lib/agent/allowed";
import { agentLimit } from "@/lib/agent-limit";
import { clientKey } from "@/lib/rate-limit";
import { readPaged } from "@/lib/analytics/paging";
import { MEMORY_DAYS, MIN_VISITOR_TURNS, cleanRecap, mergeRecap, recapPrompt, visitorTurns, type MemoryNames, type MemoryRow, type RecapTurn } from "./memory";

/* Conversation memory, the server half: folds a finished conversation into its browser's visitor_memory row with
 * one AUX_MODEL call. Run daily by /api/cron/visitor-recap and, for a same-day return, once on a returning visitor's
 * first turn (catchUpRecap). Never for the owner (no visitor id), evals (no session), bots, or a browser that said
 * "forget me" (memory_off). Every export catches everything: memory must never cost a chat. */

const IDLE_MS = 30 * 60_000;      // a conversation is recapped once it has been quiet this long
const MAX_MESSAGES = 200;         // newest rows read per conversation (the prompt keeps only the last 6,000 characters)
const MAX_CANDIDATES = 200;       // sessions inspected per pendingRecaps call (keeps every .in() list short)
const RECAP_MAX_TOKENS = 800;     // a recap is ~200 tokens of JSON; the rest is room for minimal reasoning
const DAY_MS = 86_400_000;

export type RecapOutcome = "stored" | "skipped" | "failed";

/** Real names a recap's topics may use, plus the capitalized words that are never a person (looks, games, stack). */
async function memoryNames(): Promise<MemoryNames> {
  const [content, palettes] = await Promise.all([getContent(), getPalettes()]);
  const a = allowedFor(content, palettes);
  return {
    projects: content.projects.map((p) => ({ slug: p.slug, title: p.title })),
    roles: content.experience.map((r) => ({ slug: r.slug, role: r.role, org: r.org })),
    words: [...a.looks.map((l) => l.name), ...a.games.map((g) => g.name), content.education.school, ...Object.values(content.stack).flat(), ...content.places.map((p) => p.city)],
  };
}

/** Folds one conversation into its visitor's memory. The session is claimed first (recap_at set only where it is still
 *  null), so the cron and a catch-up can never recap it twice; a failed model call releases the claim for a later run.
 *  Sensitive or empty conversations store nothing; a visitor who asked not to be remembered gets memory turned off. */
export async function recapSession(sessionId: string): Promise<RecapOutcome> {
  const db = adminClient();
  let claimed = false;
  try {
    const { data: claim, error } = await db.from("agent_sessions").update({ recap_at: new Date().toISOString() })
      .eq("id", sessionId).is("recap_at", null).not("visitor_id", "is", null).eq("is_owner", false).select("visitor_id");
    if (error) throw error;
    const visitorId = claim?.[0]?.visitor_id as string | undefined;
    if (!visitorId) return "skipped"; // gone, the owner's, or already claimed by another run
    claimed = true;

    const [who, msgs, prev] = await Promise.all([
      db.from("visitors").select("is_bot,memory_off").eq("id", visitorId).maybeSingle(),
      db.from("agent_messages").select("role,content").eq("session_id", sessionId).in("role", ["user", "assistant"])
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(MAX_MESSAGES),
      db.from("visitor_memory").select("summary,topics,open_loops,hiring,sessions,updated_at,expires_at").eq("visitor_id", visitorId).maybeSingle(),
    ]);
    if (who.error || msgs.error) throw who.error ?? msgs.error;
    if (!who.data || who.data.is_bot || who.data.memory_off) return "skipped";
    const turns = ((msgs.data ?? []) as RecapTurn[]).reverse(); // read newest first so a long conversation keeps its end
    if (visitorTurns(turns) < MIN_VISITOR_TURNS) return "skipped";
    const old = prev.data as MemoryRow | null;
    const live = old && Date.parse(old.expires_at) > Date.now() ? old : null; // an expired memory awaiting the prune is not carried forward

    const names = await memoryNames();
    const out = await complete({ model: AUX_MODEL, maxTokens: RECAP_MAX_TOKENS, reasoningEffort: "minimal", json: true, feature: "recap", messages: recapPrompt(live, turns, names), signal: AbortSignal.timeout(15_000) });
    const clean = cleanRecap(out.content, names);
    if (!clean.ok) {
      if (clean.why === "opt-out") await turnOff(visitorId);
      if (clean.why === "invalid") console.error("[memory] recap was not valid JSON for session", sessionId);
      return "skipped";
    }

    const m = mergeRecap(live, clean.recap);
    const now = Date.now();
    const { error: ue } = await db.from("visitor_memory").upsert({
      visitor_id: visitorId, summary: m.summary, topics: m.topics, open_loops: m.loops, hiring: m.hiring,
      sessions: (live?.sessions ?? 0) + 1, updated_at: new Date(now).toISOString(), expires_at: new Date(now + MEMORY_DAYS * DAY_MS).toISOString(),
    }, { onConflict: "visitor_id" });
    if (ue) throw ue;
    // "forget me" sets memory_off before deleting, so checking after the write closes the race with a forget mid-recap
    const { data: after } = await db.from("visitors").select("memory_off").eq("id", visitorId).maybeSingle();
    if (!after || after.memory_off) { await db.from("visitor_memory").delete().eq("visitor_id", visitorId); return "skipped"; }
    return "stored";
  } catch (e) {
    console.error("[memory] recap failed:", e instanceof Error ? e.message : e);
    if (claimed) await db.from("agent_sessions").update({ recap_at: null }).eq("id", sessionId).then(() => {}, () => {});
    return "failed";
  }
}

/** The visitor asked (in the conversation) not to be remembered: memory off first, then the row goes, as in forgetVisitor. */
async function turnOff(visitorId: string): Promise<void> {
  const db = adminClient();
  await db.from("visitors").update({ memory_off: true }).eq("id", visitorId);
  await db.from("visitor_memory").delete().eq("visitor_id", visitorId);
}

/** Conversations waiting for a recap, oldest first: quiet for 30 minutes, newer than the memory window, not yet
 *  recapped, from a visitor who is not a bot and has memory on, with at least two visitor turns. One visitor's when
 *  `visitorId` is given, otherwise anyone's (the cron). Quiet conversations with fewer turns are marked done here so
 *  they stop crowding the queue. Returns [] on any error (including before the migration is applied). */
export async function pendingRecaps(visitorId: string | null, limit: number): Promise<string[]> {
  try {
    const db = adminClient();
    const now = Date.now();
    let q = db.from("agent_sessions").select("id, visitors!inner(memory_off,is_bot)")
      .is("recap_at", null).eq("is_owner", false).lt("last_at", new Date(now - IDLE_MS).toISOString()).gt("last_at", new Date(now - MEMORY_DAYS * DAY_MS).toISOString())
      .eq("visitors.memory_off", false).eq("visitors.is_bot", false)
      .order("last_at", { ascending: true }).limit(Math.min(limit * 2, MAX_CANDIDATES));
    q = visitorId ? q.eq("visitor_id", visitorId) : q.not("visitor_id", "is", null);
    const { data, error } = await q;
    if (error) throw error;
    const ids = (data ?? []).map((r) => r.id as string);
    if (!ids.length) return [];
    const users = await readPaged<{ session_id: string }>((a, b) => db.from("agent_messages").select("session_id").eq("role", "user").in("session_id", ids).order("id").range(a, b), 50_000);
    const n = new Map<string, number>();
    for (const u of users) n.set(u.session_id, (n.get(u.session_id) ?? 0) + 1);
    const thin = ids.filter((id) => (n.get(id) ?? 0) < MIN_VISITOR_TURNS);
    if (thin.length) await db.from("agent_sessions").update({ recap_at: new Date(now).toISOString() }).in("id", thin).is("recap_at", null);
    return ids.filter((id) => (n.get(id) ?? 0) >= MIN_VISITOR_TURNS).slice(0, limit);
  } catch (e) {
    console.error("[memory] pendingRecaps failed:", e instanceof Error ? e.message : e);
    return [];
  }
}

/** A returning visitor's first turn: recaps their oldest waiting conversation (at most one), so a same-day return still
 *  gets its callback before the daily cron runs. Limited to 2 per visitor key and 200 site-wide per hour. Wrap in after(). */
export async function catchUpRecap(req: Request, visitorId: string | null): Promise<void> {
  if (!visitorId) return;
  try {
    const [id] = await pendingRecaps(visitorId, 1);
    if (!id) return; // nothing waiting: spend no rate-limit hit
    const limited = await agentLimit(req, "recap", clientKey(req), 2, 200);
    if (limited.ok) await recapSession(id);
  } catch (e) {
    console.error("[memory] catch-up failed:", e instanceof Error ? e.message : e);
  }
}

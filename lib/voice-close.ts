import { adminClient } from "@/lib/supabase-server";

/** The 10-minute limit on voice mode, held on the server too. The page ends its own session (components/site/agent/live),
 *  but a page that is changed, frozen or never says goodbye would leave one running, and it is billed by the minute.
 *  Every session is noted when it starts; one still noted past the limit is ended from here. There is no timer: the
 *  uptime ping (/api/health, every 5 minutes) and each voice start run it, so none lives past about 15 minutes. */

const BUCKET = "live-open"; // rows of rate_limit_hits: the session id, and when its conversation began
const LIMIT_MS = 10.5 * 60_000; // the page's 10 minutes and a little slack
const GIVE_UP_MS = 20 * 60_000; // one that still can't be reached by then was over already
const WAIT_MS = 8000;

/** Notes a session that has just started; `began` is when its conversation did (a voice swap carries on an older one). */
export async function noteLive(id: string | undefined, began = Date.now()) {
  if (!id) return;
  const { error } = await adminClient().from("rate_limit_hits").insert({ bucket: BUCKET, key: id, created_at: new Date(began).toISOString() });
  if (error) console.error("[voice] session not noted:", error.message);
}

/** Ends one session over OpenAI's server-side connection. False when it couldn't be reached (usually: already over). */
export function closeLive(id: string): Promise<boolean> {
  return new Promise((done) => {
    // Node's own WebSocket takes headers as its second argument; the DOM's type doesn't know
    const Socket = WebSocket as unknown as new (url: string, o: { headers: Record<string, string> }) => WebSocket;
    const ws = new Socket(`wss://api.openai.com/v1/live/sessions/${encodeURIComponent(id)}/attach`, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } });
    let sent = false;
    const end = (ok: boolean) => { clearTimeout(t); try { ws.close(); } catch { /* never opened */ } done(ok); };
    const t = setTimeout(() => end(false), WAIT_MS);
    ws.onopen = () => { sent = true; ws.send(JSON.stringify({ type: "session.close" })); };
    ws.onmessage = (e) => { try { if ((JSON.parse(String(e.data)) as { type?: string }).type === "session.closed") end(true); } catch { /* not ours to read */ } };
    ws.onerror = () => end(false);
    ws.onclose = () => end(sent);
  });
}

/** Ends every session that is past the limit. Never throws: it runs after another request's answer. */
export async function endOldLive(): Promise<void> {
  try {
    const db = adminClient(), now = Date.now();
    const { data } = await db.from("rate_limit_hits").select("id, key, created_at").eq("bucket", BUCKET).lt("created_at", new Date(now - LIMIT_MS).toISOString()).limit(20);
    await Promise.all((data ?? []).map(async (r) => {
      const ok = await closeLive(r.key as string);
      if (ok) console.warn("[voice] ended a session the page had left running");
      if (ok || now - Date.parse(r.created_at as string) > GIVE_UP_MS) await db.from("rate_limit_hits").delete().eq("id", r.id);
    }));
  } catch (err) { console.error("[voice] old sessions not checked:", err); }
}

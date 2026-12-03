import { requireAuth } from "@/app/admin/auth-helper";
import AdminFrame from "@/components/admin/AdminFrame";
import { ChatsView } from "@/components/admin/Chats";
import { parseFilters, type Filters } from "@/lib/agent/chats";
import { LIST_LIMIT, listSessions, type SessionSummary } from "@/lib/agent/chats-query";
import { serverNow, sessionStrips } from "@/lib/analytics/server";

export const metadata = { title: "Chats" };

/** The older/newest links for a list capped at LIST_LIMIT. listSessions has no offset, so "older" reuses the `to`
 *  filter as a cursor: through the oldest shown (UTC) day, which repeats that day's rows rather than skip any; if
 *  that day alone fills a page, it steps to the day before so the pager can never stand still. */
function pagerFor(rows: SessionSummary[], f: Filters): { newer: string | null; older: string | null } {
  const qs = (to: string | null) => {
    const p = new URLSearchParams();
    if (f.q) p.set("q", f.q);
    if (f.email) p.set("email", "1");
    if (f.followUp) p.set("follow", "1");
    if (f.from) p.set("from", f.from);
    if (to) p.set("to", to);
    const s = p.toString();
    return `/admin/chats${s ? `?${s}` : ""}`;
  };
  const oldest = rows.at(-1)?.created_at.slice(0, 10) ?? null;
  const cursor = oldest === f.to && oldest ? new Date(Date.parse(`${oldest}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : oldest;
  return { newer: f.to ? qs(null) : null, older: rows.length >= LIST_LIMIT && cursor ? qs(cursor) : null };
}

/** /admin/chats: every agent conversation, newest first, with filters, a pager and each one's glyph strip. Admin only. */
export default async function ChatsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAuth();
  const f = parseFilters(await searchParams);
  const rows = await listSessions(f);
  const strips = await sessionStrips(rows.map((r) => r.id));
  return (
    <AdminFrame tab="chats">
      <ChatsView rows={rows} f={f} base="/admin" now={await serverNow()} strips={strips} pager={pagerFor(rows, f)} />
    </AdminFrame>
  );
}

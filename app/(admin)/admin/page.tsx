import { requireAuth } from "@/app/admin/auth-helper";
import AdminFrame from "@/components/admin/AdminFrame";
import Overview from "@/components/admin/Overview";
import { toOverview } from "@/lib/analytics/overview";
import { getDashboard } from "@/lib/analytics/server";
import { parsePeriod } from "@/lib/analytics/shape";
import { writeSummary } from "./actions";
import { setOpenAIBalance } from "@/app/admin/actions";

export const metadata = { title: "Dashboard" };

/** /admin: the overview for one period (?period=24h|7d|30d|all): pixel cards, detail in drawers. Admin only. */
export default async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAuth();
  const period = parsePeriod((await searchParams).period);
  const d = await getDashboard(period), o = toOverview(d);
  return (
    <AdminFrame tab="overview" alerts={o.alerts.length}>
      <Overview o={o} at={Date.parse(d.generatedAt)} base="/admin" period={period} write={writeSummary.bind(null, period)} setBalance={setOpenAIBalance} />
    </AdminFrame>
  );
}

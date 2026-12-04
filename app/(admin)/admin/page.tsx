import { requireAuth } from "@/app/admin/auth-helper";
import AdminFrame from "@/components/admin/AdminFrame";
import Overview, { NeedPill } from "@/components/admin/Overview";
import { toOverview } from "@/lib/analytics/overview";
import { getDashboard } from "@/lib/analytics/server";
import { parsePeriod } from "@/lib/analytics/shape";
import { writeSummary } from "./actions";
import { setOpenAIBalance } from "@/app/admin/actions";

export const metadata = { title: "Dashboard" };

/** /admin: the overview for one period (?period=24h|7d|30d|all): graphic tiles, detail in drawers. Admin only. */
export default async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAuth();
  const period = parsePeriod((await searchParams).period);
  const o = toOverview(await getDashboard(period));
  return (
    <AdminFrame tab="overview" period={period} actions={<NeedPill n={o.alerts.length} />}>
      <Overview o={o} write={writeSummary.bind(null, period)} setBalance={setOpenAIBalance} />
    </AdminFrame>
  );
}

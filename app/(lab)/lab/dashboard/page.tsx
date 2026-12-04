import AdminFrame from "@/components/admin/AdminFrame";
import Overview, { NeedPill } from "@/components/admin/Overview";
import { toOverview } from "@/lib/analytics/overview";
import { dashboardFixture, SAMPLE_SUMMARY } from "@/lib/analytics/fixture";
import { parsePeriod } from "@/lib/analytics/shape";
import { fontVars, labGuard } from "./look";

/** /lab/dashboard?period=<p>: the admin overview on fixture data (local only). */
export default async function DashboardLab({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  labGuard();
  const period = parsePeriod((await searchParams).period);
  const o = toOverview(dashboardFixture(period), "/lab/dashboard");
  return (
    <div className={fontVars}>
      <AdminFrame tab="overview" base="/lab/dashboard" period={period} live={false} actions={<NeedPill n={o.alerts.length} />}>
        <Overview o={o} sample={SAMPLE_SUMMARY} />
      </AdminFrame>
    </div>
  );
}

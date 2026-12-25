import AdminFrame from "@/components/admin/AdminFrame";
import Overview from "@/components/admin/Overview";
import { toOverview } from "@/lib/analytics/overview";
import { dashboardFixture, SAMPLE_SUMMARY } from "@/lib/analytics/fixture";
import { parsePeriod } from "@/lib/analytics/shape";
import { fontVars, labGuard } from "./look";

/** /lab/dashboard?period=<p>: the admin overview on fixture data (local only). */
export default async function DashboardLab({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  labGuard();
  const period = parsePeriod((await searchParams).period);
  const d = dashboardFixture(period), o = toOverview(d, "/lab/dashboard");
  return (
    <div className={fontVars}>
      <AdminFrame tab="overview" base="/lab/dashboard" alerts={o.alerts.length}>
        <Overview o={o} at={Date.parse(d.generatedAt)} base="/lab/dashboard" period={period} sample={SAMPLE_SUMMARY} />
      </AdminFrame>
    </div>
  );
}

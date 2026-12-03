import type { StatusData } from "./types";
import { statusFixture, trafficFixture } from "./fixture";
import { isStale } from "./format";
import { getPublicTrafficBoth, getPublicTrafficCached } from "@/lib/analytics/server";
import type { PublicTraffic } from "@/lib/analytics/types";
import { buildStatus, getStatus } from "@/lib/agent/status-server";

/** A cached read older than this is replaced by a fresh one. unstable_cache serves stale-while-revalidate, so the
 *  first view after a quiet night would otherwise show an hours-old snapshot. */
const MAX_AGE_MS = 3 * 60_000;

/** True when `v` looks like the payload (enough to render without throwing); anything else is treated as unavailable. */
function isStatus(v: unknown): v is StatusData {
  const d = v as StatusData | null;
  return !!d && typeof d === "object" && !!d.windows?.["24h"] && !!d.windows?.["7d"] && !!d.uptime && Array.isArray(d.uptime.recent) && !!d.build;
}

/** The status payload, read from the DB (cached 60s in getStatus, re-read when the cached copy is stale). Returns
 *  null when the DB is unreachable or the payload is malformed, so the page can say so honestly instead of showing
 *  zeros. STATUS_FIXTURE=1 serves sample data for design work only. */
export async function loadStatus(): Promise<StatusData | null> {
  if (process.env.STATUS_FIXTURE === "1") return statusFixture(Date.now() - (Date.now() % 3_600_000));
  try {
    let data: unknown = await getStatus();
    if (isStatus(data) && isStale(data.generatedAt, Date.now(), MAX_AGE_MS)) data = await buildStatus();
    return isStatus(data) ? data : null;
  } catch {
    return null; // buildStatus throws when every RPC failed: an outage
  }
}

/** Visitor counts for /status (counts and folded country totals only); null per window when unavailable. */
export async function loadTraffic(): Promise<Record<"24h" | "7d", PublicTraffic | null>> {
  if (process.env.STATUS_FIXTURE === "1") return { "24h": trafficFixture("24h"), "7d": trafficFixture("7d") };
  try {
    let t = await getPublicTrafficCached();
    // entries cached before the stamp existed have no `at`, and count as stale
    if (isStale(t.at ?? 0, Date.now(), MAX_AGE_MS)) t = await getPublicTrafficBoth();
    return { "24h": t["24h"], "7d": t["7d"] };
  } catch {
    return { "24h": null, "7d": null };
  }
}

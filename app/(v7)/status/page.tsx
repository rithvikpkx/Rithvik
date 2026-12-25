import type { Metadata } from "next";
import Link from "next/link";
import "@/components/admin/admin.css";
import PixelMap from "@/components/admin/PixelMap";
import Px, { StatusMark } from "@/components/admin/Px";
import { Card, Empty, Ico, Sq } from "@/components/admin/ui";
import Mark from "@/components/site/mark/Mark";
import { clock, timeChart, type Chart } from "@/lib/analytics/chart";
import { centroid } from "@/lib/analytics/geo";
import { serverNow } from "@/lib/analytics/server";
import { toMs } from "@/lib/charts/scale";
import { checkGrid, TONE, type Place } from "@/lib/pixel";
import { fmtAge, fmtInt, fmtMs, fmtRate, fmtUptime, fmtUsd, healthState } from "@/lib/status/format";
import { loadStatus, loadTraffic } from "@/lib/status/load";

export const metadata: Metadata = {
  title: "Status",
  description: "Live uptime, visitors, response times, errors and cost for rithvik.ai and its chat agent.",
  alternates: { canonical: "/status" },
};

const HOUR = 3_600_000;
/** A column chart with its axes. */
const Plot = ({ c, label }: { c: Chart; label: string }) => (
  <div className="plot">
    <Px {...c} label={label} />
    <div className="axis-y" aria-hidden="true">{c.axis.map((a, i) => <span key={i}>{a}</span>)}</div>
    <div className="axis-x" aria-hidden="true">{c.ticks.map((t, i) => <span key={i}>{t}</span>)}</div>
  </div>
);

/** /status: the public, condensed version of the admin dashboard in the same squares. Counts and timings only: no IPs,
 *  organisations, emails, questions or cities, and countries with fewer than three visitors are grouped as "other"; the
 *  map marks a country at its centre, never a place. Server-rendered; the 24h / 7d switch is a link. */
export default async function StatusPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const range = (await searchParams).range === "7d" ? "7d" : "24h";
  const [data, traffic, now] = await Promise.all([loadStatus(), loadTraffic(), serverNow()]);
  const state = data ? healthState(data.uptime.recent, now) : null, tone = state?.tone ?? "none";
  const w = data?.windows[range], t = traffic[range];
  const span = range === "24h" ? "last 24 hours" : "last 7 days", bars = { rows: 12, width: range === "24h" ? 48 : 84 };
  const end = data ? toMs(data.generatedAt) : now;
  const up = (f: number | null | undefined) => fmtUptime(typeof f === "number" ? f * 100 : null);
  const places = (t?.countries ?? []).flatMap((c): Place[] => { const at = centroid(c.code); return at ? [{ lat: at[0], lng: at[1], value: c.visitors, label: c.name }] : []; });

  return (
    <div className="dash">
      <main className="main solo">
        <header className="top">
          <Link className="brand" href="/" aria-label="rithvik.ai home"><span><Mark kind="solid" blink label="" /></span>rithvik.ai</Link>
          <nav className="seg end" aria-label="Time range">
            <a href="/status" aria-current={range === "24h" ? "true" : undefined}>24h</a>
            <a href="/status?range=7d" aria-current={range === "7d" ? "true" : undefined}>7d</a>
          </nav>
        </header>
        <section className="hero" aria-label="Current status">
          <div>
            <h1 className="state">{tone === "good" ? "Everything is working" : tone === "bad" ? "The site is having trouble" : data ? state!.text : "No status data right now"}</h1>
            <p className="st"><Sq t={tone === "good" ? TONE.lime : tone === "bad" ? TONE.orange : TONE.low} />{data ? `Updated ${fmtAge(data.generatedAt, now)}` : "That says nothing about the site itself. Try again in a minute."}</p>
          </div>
          <StatusMark tone={tone} />
        </section>

        {data && w && (
          <div className="grid">
            <Card icon="bolt" title="Health checks" aside={<span className="legend end"><span><Sq t={TONE.faint} />Fast</span><span><Sq t={TONE.high} />Slow</span><span><Sq t={TONE.orange} />Failed</span></span>}>
              {data.uptime.recent.length ? <>
                {/* the same day twice: wide for screens, folded for phones (CSS shows one) */}
                {[72, 36].map((cols) => <div key={cols} className={cols === 72 ? "wide-only" : "phone-only"}><Px {...checkGrid(data.uptime.recent, end, cols, (x) => `${clock(x)} UTC`)} label="Health checks over the last 24 hours, one square per five minutes" /></div>)}
                <div className="axis-x" aria-hidden="true">{[24, 18, 12, 6].map((h) => <span key={h}>{clock(end - h * HOUR)}</span>)}<span>Now, UTC</span></div>
              </> : <Empty>Health checks appear here once the five-minute uptime job is running.</Empty>}
            </Card>
            {([["bolt", "Uptime", up(data.uptime["30d"]), "over 30 days"], ["people", "Visitors", fmtInt(t?.visitors), range === "24h" ? "in 24 hours" : "in 7 days"], ["ask", "Answer time", fmtMs(w.totalMs.p50), "typical"]] as const).map(([icon, label, value, note]) => (
              <Card key={label} span={4}><span className="row mut"><Ico name={icon} />{label}</span><p className="big">{value}<small>{note}</small></p></Card>
            ))}
            <Card icon="globe" title="Where visits come from">
              {t && t.visitors ? <>
                <PixelMap places={places} home={false} trails={false} />
                <div className="legend">{t.countries.map((c) => <span key={c.code}><Sq t={TONE.teal} />{c.name} <b>{fmtInt(c.visitors)}</b></span>)}{t.other > 0 && <span><Sq t={TONE.low} />Other <b>{fmtInt(t.other)}</b></span>}</div>
              </> : <Empty>{t ? `No visitors in the ${span}.` : "Visitor counts are unavailable right now."}</Empty>}
            </Card>
            <Card icon="people" title="Visits" span={6} aside={t && <span className="end mut sm">{fmtInt(t.visits)}</span>}>
              {t && t.visits ? <Plot c={timeChart({ times: t.series.map((b) => b.t), now: t.series.map((b) => b.visits), ...bars })} label={`Visits, ${span}: ${fmtInt(t.visits)}`} /> : <Empty>{t ? `No visits in the ${span}.` : "Visit counts are unavailable right now."}</Empty>}
            </Card>
            <Card icon="ask" title="Agent requests" span={6} aside={w.requests > 0 && <span className="end mut sm"><span className={w.errors ? "bad" : undefined}>{fmtRate(w.errorRate)} failed</span> · {fmtRate(w.cacheHitRate)} cached</span>}>
              {w.requests ? <>
                <Plot c={timeChart({ times: w.series.map((b) => toMs(b.t)), now: w.series.map((b) => b.requests), ...bars })} label={`Requests, ${span}: ${fmtInt(w.requests)}`} />
                <p className="mut sm">{fmtInt(w.requests)} request{w.requests === 1 ? "" : "s"} · {fmtMs(w.ttfbMs.p50)} to the first word · {fmtInt(w.tokens)} tokens · {fmtUsd(w.estCostUsd)}</p>
              </> : <Empty>No chat requests in the {span}.</Empty>}
            </Card>
          </div>
        )}

        <details className="measured">
          <summary>How this is measured</summary>
          <p>
            Uptime comes from a synthetic check every five minutes against the site&rsquo;s health endpoint. Visitors are counted by the
            site&rsquo;s own first-party analytics with known bots removed; only totals and country counts are shown, and countries with fewer
            than three visitors are grouped so no one stands out. Chat numbers are counted per request: model, tokens, timings, errors and
            cache hits, never message text. Cost is an estimate from token counts and list prices. {data && <>Build {data.build.commit ? data.build.commit.slice(0, 7) : "unknown"} · {w?.models.map((m) => m.model).join(", ") || data.build.model}.</>} <a className="u" href="/privacy">Privacy</a>.
          </p>
        </details>
      </main>
    </div>
  );
}

/** The "Costs & APIs" dashboard section: exact billed spend (OpenAI Costs API), when each provider's money or credits
 *  run out and when to top up, where the spend goes by feature (exact tokens from api_usage at list price), and each
 *  provider's health. Server-rendered from Dashboard.costs; the balance form and the chart are the client islands. */
import type { Costs as C, Funds } from "@/lib/analytics/types";
import { fmtInt, fmtMs } from "@/lib/status/format";
import BalanceForm from "./BalanceForm";
import Pulse from "./Pulse";
import { ago, Empty, Panel, Section } from "./ui";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;
/** Exact dollars: cents, "<$0.01" for dust, a dash for unknown. */
const usd = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "–" : n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const date = (iso: string) => { const d = new Date(iso); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const inDays = (iso: string, now: number) => { const d = Math.round((Date.parse(iso) - now) / DAY); return d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`; };
const NAME = { openai: "OpenAI", elevenlabs: "ElevenLabs", resend: "Resend" } as Record<string, string>;
const STATUS = { ok: "fine", soon: "top up soon", urgent: "top up now", out: "out of funds", unknown: "no forecast yet" };
const amount = (f: Funds, v: number | null) => (f.unit === "usd" ? usd(v) : v === null ? "–" : `${fmtInt(Math.round(v))} credits`);

/** One provider's runway: what's left, the daily burn, the run-out date and the date to top up by. */
function Runway({ f, now }: { f: Funds; now: number }) {
  return (
    <div className={`d-fund f-${f.status}`}>
      <div className="d-fund-h"><b>{NAME[f.provider]}</b><span>{STATUS[f.status]}</span></div>
      <dl className="d-kv">
        <div><dt>left</dt><dd>{amount(f, f.remaining)}</dd></div>
        <div><dt>spending</dt><dd>{f.perDay === null ? "–" : `${amount(f, f.perDay)} / day`}</dd></div>
        {f.lastsToReset ? <div><dt>resets</dt><dd>{f.resetAt ? `${date(f.resetAt)} · lasts until then` : "–"}</dd></div> : <>
          <div><dt>runs out</dt><dd>{f.runOut ? `${date(f.runOut)} · ${inDays(f.runOut, now)}` : "–"}</dd></div>
          <div><dt>top up by</dt><dd>{f.topUpBy ? `${date(f.topUpBy)} · ${inDays(f.topUpBy, now)}` : "–"}</dd></div>
          {f.resetAt ? <div><dt>resets</dt><dd>{date(f.resetAt)}</dd></div> : null}
        </>}
        {f.anchorAt ? <div><dt>balance entered</dt><dd>{ago(f.anchorAt, now)}</dd></div> : null}
      </dl>
      {f.note ? <p className="d-note">{f.note}</p> : null}
    </div>
  );
}

export default function Costs({ c, n, span, labels, now, setBalance }: {
  c: C; n: string; span: string; labels: (iso: string) => string; now: number;
  setBalance?: (usd: number) => Promise<{ error?: string }>;
}) {
  const openai = c.funds.find((f) => f.provider === "openai");
  return (
    <Section id="costs" n={n} title="Costs & APIs" meta={c.configured.openaiBilling ? "billed spend is exact · from the openai costs api" : "add OPENAI_ADMIN_KEY for exact billed spend"}>
      <ul className="d-stats">
        <li><b>{usd(c.billed)}</b><span>openai billed, {span}</span><small>{c.configured.openaiBilling ? "exact" : "needs admin key"}</small></li>
        <li><b>{usd(c.month.toDate)}</b><span>this month</span><small>{c.month.projected === null ? "–" : `~${usd(c.month.projected)} by month end`}</small></li>
        {c.funds.map((f) => (
          <li key={f.provider} className={`f-${f.status}`}>
            <b>{f.unit === "usd" ? usd(f.remaining) : f.remaining === null ? "–" : fmtInt(Math.round(f.remaining))}</b>
            <span>{NAME[f.provider]} {f.unit === "usd" ? "balance" : "credits"} left</span>
            <small>{f.lastsToReset ? "lasts until reset" : f.runOut ? `runs out ${date(f.runOut)}` : STATUS[f.status]}</small>
          </li>
        ))}
      </ul>
      <div className="d-grid">
        <Panel label="when to top up" span={5} i={0}>
          {c.funds.length ? c.funds.map((f) => <Runway key={f.provider} f={f} now={now} />) : (
            <Empty>Add OPENAI_ADMIN_KEY (an OpenAI admin key) for OpenAI, and ELEVENLABS_API_KEY for ElevenLabs credits, to get run-out dates.</Empty>
          )}
          {openai && setBalance ? <BalanceForm save={setBalance} /> : null}
        </Panel>
        <Panel label="billed per day" span={7} i={1} aside="openai · utc days">
          {c.series.length ? <Pulse tone="amber" title={`OpenAI spend per day, ${span}`} labels={c.series.map((s) => labels(s.t))}
            series={[{ name: "usd", values: c.series.map((s) => Math.round(s.usd * 100) / 100) }]} height={150} />
            : <Empty>{c.configured.openaiBilling ? "No billed spend in this period yet." : "Daily billed spend appears once OPENAI_ADMIN_KEY is set."}</Empty>}
          {c.items.length ? <>
            <h4 className="d-sub">billed by line item</h4>
            <dl className="d-kv">{c.items.slice(0, 8).map((it) => <div key={it.label}><dt>{it.label}</dt><dd>{usd(it.value)}</dd></div>)}</dl>
          </> : null}
        </Panel>
        <Panel label="where it goes" span={12} i={2} aside={c.billed === null ? "exact tokens × list price" : `priced features ${usd(c.listUsd)} · openai billed ${usd(c.billed)} (voice and read-aloud bill per audio, see line items)`}>
          {c.usage.length ? (
            <table className="d-table">
              <thead><tr><th>feature</th><th>model</th><th>calls</th><th>tokens in</th><th>cached</th><th>tokens out</th><th>chars</th><th>list $</th></tr></thead>
              <tbody>{c.usage.map((u) => (
                <tr key={`${u.provider}-${u.feature}-${u.model}-${u.owner}`}>
                  <td>{u.feature}{u.owner ? <em> you</em> : null}</td><td>{u.model || NAME[u.provider] || u.provider}</td>
                  <td>{fmtInt(u.calls)}{u.errors ? <em className="bad"> {fmtInt(u.errors)} failed</em> : null}</td>
                  <td>{u.tokensIn ? fmtInt(u.tokensIn) : "–"}</td><td>{u.tokensCached ? fmtInt(u.tokensCached) : "–"}</td>
                  <td>{u.tokensOut ? fmtInt(u.tokensOut) : "–"}</td><td>{u.chars ? fmtInt(u.chars) : "–"}</td><td>{usd(u.usd)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <Empty>Every paid API call is listed here by feature once supabase/api_usage_migration.sql is applied.</Empty>}
        </Panel>
        <Panel label="providers" span={12} i={3}>
          <table className="d-table">
            <thead><tr><th>provider</th><th>key</th><th>calls</th><th>failed</th><th>typical latency</th><th>last success</th><th>last failure</th></tr></thead>
            <tbody>{c.providers.map((p) => (
              <tr key={p.provider}>
                <td>{NAME[p.provider] ?? p.provider}</td><td>{p.key ? "set" : <em className="bad">missing</em>}</td>
                <td>{fmtInt(p.calls)}</td><td>{p.errors ? <em className="bad">{fmtInt(p.errors)}</em> : "0"}</td><td>{fmtMs(p.p50Ms)}</td>
                <td>{p.lastOk ? ago(p.lastOk, now) : "–"}</td><td>{p.lastErr ? ago(p.lastErr, now) : "–"}</td>
              </tr>
            ))}</tbody>
          </table>
        </Panel>
      </div>
    </Section>
  );
}

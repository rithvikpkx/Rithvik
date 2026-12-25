"use client";
/** The /admin overview: four numbers that drive one chart, then pixel cards (uptime, map, leads, answers, sources, reading
 *  depth, funds). "Details" opens a drawer with everything behind a card; the open drawer is the page's #hash, so the
 *  sidebar and links from other pages open one too. All data comes pre-shaped from lib/analytics/overview.ts. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Overview as O, Tone } from "@/lib/analytics/overview";
import { PERIODS } from "@/lib/analytics/shape";
import type { Period } from "@/lib/analytics/types";
import { grid, PART_TONES, TONE, type Place } from "@/lib/pixel";
import AiSummary from "./AiSummary";
import BalanceForm from "./BalanceForm";
import { Live } from "./live";
import PixelMap from "./PixelMap";
import Px from "./Px";
import { ago, Bar, Card, Empty, Ico, Sigil, Sq } from "./ui";

const SHADE: Record<Tone, string> = { accent: TONE.lime, good: TONE.lime, warn: TONE.orange, bad: TONE.orange, dim: TONE.low };
const ICON: Record<string, string> = { people: "people", questions: "ask", leads: "star", spend: "coin" };

const onHash = (f: () => void) => { window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); };
/** The open drawer's key ("" = none), from the URL's hash. */
const useHash = () => useSyncExternalStore(onHash, () => location.hash.slice(1), () => "");
/** Closes the drawer without adding a history entry or scrolling. */
const close = () => { history.replaceState(history.state, "", location.pathname + location.search); window.dispatchEvent(new Event("hashchange")); };
const Details = ({ to }: { to: string }) => <a className="more" href={`#${to}`} aria-label={`Details: ${to}`}>Details →</a>;

export default function Overview({ o, at, base, period, write, sample, setBalance }: {
  o: O; /** the server's clock for this data */ at: number; base: string; period: Period;
  write?: () => Promise<{ text?: string; error?: string }>; sample?: string; setBalance?: (usd: number) => Promise<{ error?: string }>;
}) {
  const [metric, setMetric] = useState("people");
  const [ping, setPing] = useState<{ place: Place; n: number } | null>(null);
  const hash = useHash();
  const k = o.kpis.find((x) => x.key === metric) ?? o.kpis[0];
  return (
    <>
      <header className="head">
        <div>
          <h1>Overview</h1>
          <Live at={at} tone={o.state.tone === "good" ? TONE.lime : o.state.tone === "bad" ? TONE.orange : TONE.low}>{o.state.text}</Live>
        </div>
        <div className="head-r">
          {o.alerts.length > 0 && <a className="btn phone" href="#attention"><Ico name="bell" />{o.alerts.length}</a>}
          <nav className="seg" aria-label="Period">{PERIODS.map((p) => <a key={p} href={`${base}?period=${p}`} aria-current={p === period ? "true" : undefined}>{p === "all" ? "All" : p}</a>)}</nav>
        </div>
      </header>

      <div className="grid">
        {o.kpis.map((x) => (
          <button key={x.key} type="button" className="card s3 kpi" aria-pressed={x.key === k.key} onClick={() => setMetric(x.key)}>
            <span className="row mut"><Ico name={ICON[x.key]} />{x.label}</span>
            <span className="row"><span className="big">{x.value}</span>{x.delta && <span className={`chip${x.good ? "" : " bad"}`}>{x.delta}</span>}</span>
            <span className="dim sm cut">{x.note}</span>
            <Px {...x.spark} label="" />
          </button>
        ))}

        <Card icon="pulse" title={k.title} span={8} aside={k.compare && <span className="legend end"><span><Sq t={TONE.mid} />Now</span><span><Sq t={TONE.high} />Ahead</span><span><Sq t={TONE.faint} />{o.before}</span></span>}>
          <div className="plot">
            <Px {...k.chart} label={`${k.title} over ${o.span}: ${k.value}`} />
            <div className="axis-y" aria-hidden="true">{k.chart.axis.map((a, i) => <span key={i}>{a}</span>)}</div>
            <div className="axis-x" aria-hidden="true">{k.chart.ticks.map((t, i) => <span key={i}>{t}</span>)}</div>
          </div>
        </Card>

        <Card icon="bolt" title="Uptime" span={4} aside={<Details to="system" />}>
          <p className="big">{o.uptime.pct}<small>% over 7 days</small></p>
          <Px {...o.uptime.pixels} label="Health checks over the last 24 hours, one square per five minutes" />
          <div className="axis-x" aria-hidden="true">{o.uptime.ticks.map((t) => <span key={t}>{t}</span>)}</div>
          {o.uptime.last && <p className="row sm"><Sq t={TONE.orange} />{o.uptime.last.text}<span className="end mut">{o.uptime.last.sub}</span></p>}
        </Card>

        <Card icon="globe" title="Where" aside={<><span className="legend"><span><Sq t={TONE.lime} />Last 24 h</span>{period !== "24h" && <span><Sq t={TONE.teal} />Earlier</span>}<span><Sq t={TONE.white} />You</span></span><Details to="where" /></>}>
          <div className="mapw">
            <PixelMap places={o.places} ping={ping} />
            {o.places.length ? (
              <ul className="places">
                {o.places.slice(0, 8).map((p) => (
                  <li key={`${p.lat},${p.lng}`}><button type="button" onClick={() => setPing((x) => ({ place: p, n: (x?.n ?? 0) + 1 }))}>
                    <Sq t={p.today ? TONE.lime : TONE.teal} /><span className="cut">{p.label.split(",")[0]}</span><span className="num">{p.value.toLocaleString("en-US")}</span>
                  </button></li>
                ))}
              </ul>
            ) : <Empty>No places in this period.</Empty>}
          </div>
        </Card>

        <Card icon="star" title="Warm leads" span={7} aside={<Details to="leads" />}>
          {o.leads.length ? (
            <ul className="list">
              {o.leads.map((l) => (
                <li key={l.id}><a className="line lead" href={l.href}>
                  <Sigil id={l.id} size={5} known /><b className="cut">{l.who}</b><span className="mut cut">{l.why}</span>
                  <Bar v={l.score / 100} n={10} tone={l.hot ? TONE.lime : TONE.high} /><span className="num">{l.score}</span><span className="dim num">{ago(l.lastSeen, at)}</span>
                </a></li>
              ))}
            </ul>
          ) : <Empty>No one worth a follow-up yet.</Empty>}
        </Card>

        <Card icon="ask" title="Agent" span={5} aside={<Details to="agent" />}>
          <div className="stats">
            <div><b className="mid">{o.answers.total}</b><span>Answers</span></div>
            <div><b className="mid">{o.answers.firstWord}<small> ms</small></b><span>First word</span></div>
            <div><b className={`mid${o.answers.failed ? " bad" : ""}`}>{o.answers.failed}</b><span>Failed</span></div>
          </div>
          {o.answers.shown > 0 ? <>
            <Px {...o.answers.pixels} max={26} label={`The latest ${o.answers.shown} answers, one square each, brighter when slower`} />
            <div className="legend"><span><Sq t={TONE.faint} />Cached</span><span><Sq t={TONE.low} />Fast</span><span><Sq t={TONE.white} />Slow</span><span><Sq t={TONE.orange} />Failed</span>{o.answers.more && <span className="dim">Latest {o.answers.shown}</span>}</div>
          </> : <Empty>No answers in this period.</Empty>}
        </Card>

        <Card icon="link" title="Sources" span={4} aside={<Details to="sources" />}>
          {o.sources.length ? <>
            <Px {...o.sourcePixels} label={`Sources: ${o.sources.map((s) => `${s.label} ${Math.round(s.pct * 100)}%`).join(", ")}`} />
            <ul className="ranks tight">{o.sources.map((s, i) => <li key={s.label}><Sq t={PART_TONES[i]} /><span className="cut">{s.label}</span><span className="num mut">{Math.round(s.pct * 100)}%</span></li>)}</ul>
          </> : <Empty>No visits in this period.</Empty>}
        </Card>

        <Card icon="read" title="How far they read" span={4} aside={<Details to="depth" />}>
          {o.depth.length ? <ul className="ranks">{o.depth.map((d) => <li key={d.label}><span className="cut cap">{d.label}</span><Bar v={d.pct} n={14} /><span className="num mut">{Math.round(d.pct * 100)}%</span></li>)}</ul> : <Empty>No reading recorded yet.</Empty>}
        </Card>

        <Card icon="coin" title="Funds" span={4} aside={<Details to="spend" />}>
          <a className="fund" href="#openai">
            <span className="row"><span className="mut">OpenAI balance</span><b className="mid end">{o.fund.value}</b></span>
            <Px cols={30} rows={1} cells={grid(30, 1, (c) => (c < Math.round(o.fund.bar * 30) ? (o.fund.tone === "good" ? TONE.high : TONE.orange) : TONE.faint))} label="" />
            <span className={`sm ${o.fund.tone === "warn" || o.fund.tone === "bad" ? "bad" : "mut"}`}>{o.fund.note}</span>
          </a>
          <div className="fund rule">
            <span className="row"><span className="mut">This month</span><b className="mid end">{o.spend.toDate}</b></span>
            {o.spend.projected && <span className="sm mut">Heading for {o.spend.projected}</span>}
          </div>
        </Card>
      </div>

      {(hash === "brief" || o.drawers[hash]) && <Drawer key={hash} o={o} k={hash} write={write} sample={sample} setBalance={setBalance} />}
    </>
  );
}

/** The panel for one key: rows with bars, plus the balance form (OpenAI) or the written brief. Esc, × and the backdrop
 *  close it; focus stays inside and returns to where it was. */
function Drawer({ o, k, write, sample, setBalance }: { o: O; k: string; write?: () => Promise<{ text?: string; error?: string }>; sample?: string; setBalance?: (usd: number) => Promise<{ error?: string }> }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); return; }
      if (e.key !== "Tab" || !box.current) return;
      const f = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input")], first = f[0], last = f.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); if (back?.isConnected) back.focus({ preventScroll: true }); };
  }, []);
  const d = k === "brief" ? { title: "Brief", sections: [] } : o.drawers[k];
  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label={d.title}>
      <div className="scrim" onClick={close} />
      <aside ref={box}>
        <header><h2>{d.title}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={close}><Ico name="x" /></button></header>
        {k === "brief" && <AiSummary write={write} sample={sample} />}
        {d.sections.map((s, i) => (
          <section key={i}>
            {s.title && <h3>{s.title}</h3>}
            {s.para && <p className="mut">{s.para}</p>}
            {s.rows.length > 0 && (
              <ul className="ranks">
                {s.rows.map((r, j) => (
                  <li key={j}>
                    <span className="lbl">{r.tone && <Sq t={SHADE[r.tone]} />}<span>{r.href ? <a href={r.href}>{r.label}</a> : r.label}{r.sub && <small>{r.sub}</small>}</span></span>
                    {r.w > 0 && <Bar v={r.w} n={10} />}
                    {r.value && <span className="num mut">{r.value}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {"balance" in d && d.balance && setBalance && <BalanceForm save={setBalance} />}
      </aside>
    </div>
  );
}

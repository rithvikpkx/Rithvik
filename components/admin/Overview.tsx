"use client";
/** The /admin overview: four numbers that drive one chart, then graphic tiles (sources donut, country bubbles, read
 *  funnel, agent ring, lead rings, uptime strip, fund gauges, spend bars). Every tile opens a drawer with the full
 *  detail, so the page shows little text at a glance. All data comes pre-shaped from lib/analytics/overview.ts. */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { linePath, ringDash, type Overview as O, type Tone } from "@/lib/analytics/overview";
import AiSummary from "./AiSummary";
import BalanceForm from "./BalanceForm";
import "./overview.css";

const TONE: Record<Tone, string> = { accent: "var(--pink)", good: "var(--mint)", warn: "var(--amber)", bad: "var(--red)", dim: "#6b6b78" };
const SHADES = ["var(--pink)", "#c9c9d0", "#7a7a86", "#3a3a45"];
const OPEN = "admin-overview-open"; // window event the header pill sends

/** The header's "N need you" pill: opens the overview's attention drawer. */
export function NeedPill({ n }: { n: number }) {
  return (
    <button type="button" className={`o-pill${n ? "" : " calm"}`} onClick={() => window.dispatchEvent(new CustomEvent(OPEN, { detail: "attention" }))}>
      <i aria-hidden="true" />{n ? `${n} need${n === 1 ? "s" : ""} you` : "all clear"}
    </button>
  );
}

/** A tile: a button that opens its drawer, with a label and an arrow. */
function Tile({ label, open, children, className }: { label: string; open: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={`o-tile${className ? ` ${className}` : ""}`} onClick={open} aria-haspopup="dialog">
      <span className="o-tl">{label}</span><span className="o-more" aria-hidden="true">↗</span>
      {children}
    </button>
  );
}

export default function Overview({ o, write, sample, setBalance }: {
  o: O; write?: () => Promise<{ text?: string; error?: string }>; sample?: string; setBalance?: (usd: number) => Promise<{ error?: string }>;
}) {
  const [metric, setMetric] = useState(o.kpis[0]?.key ?? "people");
  const [drawer, setDrawer] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const open = (k: string) => () => setDrawer(k);

  useEffect(() => {
    const onOpen = (e: Event) => setDrawer(String((e as CustomEvent).detail));
    window.addEventListener(OPEN, onOpen);
    return () => window.removeEventListener(OPEN, onOpen);
  }, []);
  useEffect(() => {
    if (!drawer) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const k = o.kpis.find((x) => x.key === metric) ?? o.kpis[0];
  const max = Math.max(1e-9, ...k.now, ...(k.prev ?? [])) * 1.12;
  const dz = drawer ? o.drawers[drawer] : null;
  const spendMax = Math.max(1e-9, ...o.spend.bars.map((b) => b.v));
  const src = ringDash(o.sources.map((s) => s.pct), 1.2), ring = ringDash(o.ring.map((s) => s.pct), 1);

  return (
    <main className="o-main">
      <div className="o-kpis">
        {o.kpis.map((x) => {
          const m = Math.max(1e-9, ...x.now) * 1.05;
          return (
            <button key={x.key} type="button" className={`o-tile o-kpi${x.key === metric ? " on" : ""}`} aria-pressed={x.key === metric} onClick={() => setMetric(x.key)}>
              <span className="o-tl">{x.label}</span>
              <span className="o-kpi-v"><span className="o-big">{x.value}</span>{x.delta && <span className={x.good ? "up" : "down"}>{x.delta}</span>}</span>
              <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className="o-spark"><path d={linePath(x.now, m, 100, 28, 2)} /></svg>
            </button>
          );
        })}
      </div>

      <section className="o-chart" aria-label={`${k.title}, ${o.span}`}>
        <header>
          <span className="o-tl">{k.title}</span>
          <span className="o-legend"><span><i className="now" />now</span>{k.prev && <span><i className="before" />before</span>}</span>
        </header>
        <svg viewBox="0 0 1000 220" preserveAspectRatio="none" role="img" aria-label={`${k.title} over ${o.span}: ${k.value}`}>
          <defs><linearGradient id="o-ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff4d8d" stopOpacity=".25" /><stop offset="1" stopColor="#ff4d8d" stopOpacity="0" /></linearGradient></defs>
          <line x1="0" y1="219" x2="1000" y2="219" className="base" />
          {k.prev && <path d={linePath(k.prev, max, 1000, 220, 8)} className="prev" />}
          <path d={linePath(k.now, max, 1000, 220, 8, true)} fill="url(#o-ga)" />
          <path d={linePath(k.now, max, 1000, 220, 8)} className="now" />
        </svg>
        <div className="o-ticks">{o.ticks.map((t, i) => <span key={`${t}-${i}`}>{t}</span>)}</div>
      </section>

      <div className="o-grid">
        <Tile label="Sources" open={open("sources")}>
          <div className="o-pair">
            <svg viewBox="0 0 100 100" aria-hidden="true" className="o-donut">
              <circle cx="50" cy="50" r="40" className="track" />
              {o.sources.map((s, i) => <circle key={s.label} cx="50" cy="50" r="40" pathLength={100} strokeDasharray={src[i].dash} strokeDashoffset={src[i].offset} style={{ stroke: SHADES[s.tone] }} />)}
            </svg>
            <ul className="o-keys">{o.sources.slice(0, 3).map((s) => <li key={s.label}><i style={{ background: SHADES[s.tone] }} /><b>{s.label}</b>{Math.round(s.pct * 100)}%</li>)}</ul>
          </div>
        </Tile>

        <Tile label="Where" open={open("where")}>
          <div className="o-bubbles" role="img" aria-label={`Visitors by country: ${o.bubbles.map((b) => `${b.label} ${b.value}`).join(", ")}`}>
            {o.bubbles.map((b, i) => (
              <span key={b.label} title={`${b.label} ${b.value}`} className={i ? "" : "top"}
                style={{ left: b.x - b.r, top: b.y - b.r, width: b.r * 2, height: b.r * 2, fontSize: i ? 10 : 14 } as CSSProperties}>{b.r > 10 ? b.code : ""}</span>
            ))}
          </div>
        </Tile>

        <Tile label="How far they read" open={open("depth")}>
          <div className="o-funnel">
            {o.funnel.map((f) => <span key={f.label} title={`${f.label} ${Math.round(f.pct * 100)}%`} className={f.drop ? "drop" : ""} style={{ width: `${Math.max(4, f.pct * 100)}%` }} />)}
          </div>
        </Tile>

        <Tile label="Agent" open={open("agent")}>
          <div className="o-pair">
            <div className="o-ring">
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="42" className="track" />
                {o.ring.map((s, i) => <circle key={s.label} cx="50" cy="50" r="42" pathLength={100} strokeDasharray={ring[i].dash} strokeDashoffset={ring[i].offset} style={{ stroke: TONE[s.color] }} />)}
              </svg>
              <span><b>{o.chats.toLocaleString("en-US")}</b>chats</span>
            </div>
            <ul className="o-keys">{o.ring.map((s) => <li key={s.label}><i style={{ background: TONE[s.color] }} />{s.label}</li>)}</ul>
          </div>
        </Tile>

        <Tile label="Warm leads" open={open("leads")}>
          <div className="o-leads">
            {o.leads.length ? o.leads.map((l) => (
              <span key={`${l.who}-${l.ini}`} title={`${l.who} · ${l.score}`}>
                <svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="27" className="track" /><circle cx="30" cy="30" r="27" pathLength={100} strokeDasharray={`${l.score} 100`} style={{ stroke: TONE[l.tone] }} /></svg>
                <b>{l.ini}</b>
              </span>
            )) : <em>No warm leads yet</em>}
          </div>
        </Tile>

        <Tile label="Uptime" open={open("system")}>
          <div className="o-up">
            <span className="o-mid good">{o.uptime.pct}</span>
            <div className="o-cells">{o.uptime.cells.map((c, i) => <i key={i} className={c} />)}</div>
          </div>
        </Tile>

        {o.gauges.map((g) => (
          <Tile key={g.key} label={g.label} open={open(g.key)}>
            <div className="o-gauge">
              <svg viewBox="0 0 120 66" aria-hidden="true">
                <path d="M 10 60 A 50 50 0 0 1 110 60" className="track" />
                <path d="M 10 60 A 50 50 0 0 1 110 60" pathLength={100} strokeDasharray={`${(g.pct * 100).toFixed(1)} 100`} style={{ stroke: TONE[g.tone] }} />
              </svg>
              <span><b className="o-mid">{g.value}</b><em style={{ color: TONE[g.tone] }}>{g.note}</em></span>
            </div>
          </Tile>
        ))}

        <Tile label="Spent this month" open={open("spend")}>
          <div className="o-spend">
            <span><b className="o-mid">{o.spend.toDate}</b>{o.spend.projected && <em>→ {o.spend.projected} by month end</em>}</span>
            <div className="o-bars">
              {o.spend.bars.length ? o.spend.bars.map((b, i) => <i key={i} title={b.label} className={i >= o.spend.bars.length - 7 ? "recent" : ""} style={{ height: `${Math.max(3, (b.v / spendMax) * 100)}%` }} />) : <em>Billed days appear once the admin key can read costs.</em>}
            </div>
          </div>
        </Tile>
      </div>

      {dz && (
        <div className="o-drawer" role="dialog" aria-modal="true" aria-label={dz.title}>
          <button type="button" className="o-scrim" aria-label="Close details" onClick={() => setDrawer(null)} />
          <aside onClick={(e) => {
            const a = (e.target as HTMLElement).closest("a");
            const h = a?.getAttribute("href");
            if (h?.startsWith("#") && o.drawers[h.slice(1)]) { e.preventDefault(); setDrawer(h.slice(1)); }
          }}>
            <header><h2>{dz.title}</h2><button ref={closeRef} type="button" aria-label="Close" onClick={() => setDrawer(null)}>×</button></header>
            {dz.summary && (write || sample) && <AiSummary write={write} sample={sample} />}
            {dz.sections.map((s, si) => (
              <section key={si}>
                {s.title && <h3>{s.title}</h3>}
                {s.para && <p>{s.para}</p>}
                {s.rows.length > 0 && (
                  <ul>
                    {s.rows.map((r, ri) => (
                      <li key={ri}>
                        <i style={{ background: r.tone ? TONE[r.tone] : "#3a3a45" }} />
                        <div>
                          {r.href ? <a href={r.href}>{r.label}</a> : <span>{r.label}</span>}
                          {r.sub && <small>{r.sub}</small>}
                          {r.w > 0 && <span className="o-bar"><span style={{ width: `${r.w * 100}%` }} /></span>}
                        </div>
                        {r.value && <b>{r.value}</b>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
            {dz.balance && setBalance && <BalanceForm save={setBalance} />}
          </aside>
        </div>
      )}
    </main>
  );
}

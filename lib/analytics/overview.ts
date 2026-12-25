/** Pure shaping for the /admin overview (components/admin/Overview.tsx): a few pixel figures at a glance, every
 *  detail one click away in a drawer. Turns one Dashboard into plain serializable data. No server imports (node:test). */
import { answerGrid, checkGrid, columns, merge, waffle, type Pixels, type Place } from "../pixel.ts";
import { healthState } from "../status/format.ts";
import { clock, day, int, timeChart, type Chart } from "./chart.ts";
import { delta, PERIOD_LABEL } from "./shape.ts";
import type { Dashboard, Funds, Lead } from "./types";

export type Tone = "accent" | "good" | "warn" | "bad" | "dim";
export type Row = { label: string; value: string; sub?: string; w: number; tone?: Tone; href?: string };
export type Section = { title?: string; para?: string; rows: Row[] };
export type Drawer = { title: string; sections: Section[]; balance?: boolean };
export type Kpi = { key: string; label: string; title: string; value: string; note: string; delta: string | null; good: boolean; spark: Pixels; chart: Chart; compare: boolean };
export type Alert = { tone: Tone; text: string; drawer: string };
export type Overview = {
  state: { tone: "none" | "bad" | "good"; text: string }; span: string; before: string; kpis: Kpi[];
  uptime: { pct: string; pixels: Pixels; ticks: string[]; last: { text: string; sub: string } | null };
  places: Place[];
  leads: { id: string; who: string; why: string; score: number; hot: boolean; lastSeen: string; href: string }[];
  answers: { total: string; firstWord: string; failed: number; pixels: Pixels; shown: number; more: boolean };
  sources: { label: string; pct: number }[]; sourcePixels: Pixels;
  depth: { label: string; pct: number }[];
  fund: { value: string; note: string; tone: Tone; /** 0-1 of the 30-square bar */ bar: number };
  spend: { toDate: string; projected: string | null };
  alerts: Alert[]; drawers: Record<string, Drawer>;
};

const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
/** Exact dollars: cents, "<$0.01" for dust, a dash for unknown. */
export const usd = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "–" : n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const signed = (d: number | null) => (d === null ? null : `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 100))}%`);

const HOUR = 3_600_000;

/** The newest failure in the last day's checks, in words: when it started and how long it lasted. */
export function lastFailure(recent: { t: string | number; ok: boolean }[]): { text: string; sub: string } | null {
  const end = recent.findLastIndex((c) => !c.ok);
  if (end < 0) return null;
  let start = end;
  while (start > 0 && !recent[start - 1].ok) start--;
  const back = recent[end + 1], from = +new Date(recent[start].t);
  return { text: `Failed at ${clock(from)} UTC`, sub: back ? `back in ${Math.max(1, Math.round((+new Date(back.t) - from) / 60_000))} min` : "still failing" };
}

const leadTone = (l: Lead): Tone => (l.tier === "hot" ? "accent" : l.tier === "warm" ? "warn" : "dim");
const fundTone = (f: Funds): Tone => (f.status === "ok" ? "good" : f.status === "soon" ? "warn" : f.status === "unknown" ? "dim" : "bad");
/** Rows with bar widths relative to the largest value. */
function rows(list: { label: string; value: number; shown?: string; sub?: string; tone?: Tone; href?: string }[], total?: number): Row[] {
  const top = Math.max(1, ...list.map((r) => r.value));
  return list.map((r) => ({ label: r.label, value: r.shown ?? (total ? `${int(r.value)} · ${pct(r.value / total)}` : int(r.value)), sub: r.sub, w: r.value / top, tone: r.tone, href: r.href }));
}

/** Everything the overview draws for one Dashboard. `base` prefixes links (the lab harness uses its own). */
export function toOverview(d: Dashboard, base = "/admin"): Overview {
  const k = d.kpis, p = d.prev, r = d.rag, c = d.costs, now = Date.parse(d.generatedAt);
  const warm = d.leads.filter((l) => l.tier !== "cool");
  const leadSeries = d.series.map((s, i) => {
    const from = Date.parse(s.t), to = i + 1 < d.series.length ? Date.parse(d.series[i + 1].t) : Infinity;
    return warm.filter((l) => { const t = Date.parse(l.lastSeen); return t >= from && t < to; }).length;
  });
  const spendNow = c.billed ?? (c.usage.length ? c.listUsd : null);

  const times = d.series.map((x) => x.t);
  const kpi = (key: string, label: string, title: string, value: string, note: string, now: number[], prev: number[] | null, change: number | null, at: string[] = times, fmt = int): Kpi => ({
    key, label, title, value, note, delta: signed(change), good: change === null || change >= 0,
    spark: columns({ now: merge(now, Math.ceil(now.length / 28) || 1), rows: 5, width: 28 }),
    chart: timeChart({ times: at, now, prev, fmt }), compare: !!prev,
  });
  const peak = d.rhythm.indexOf(Math.max(...d.rhythm)), spendDays = Math.max(1, c.series.length);
  const kpis: Kpi[] = [
    kpi("people", "People", "People", int(k.visitors), d.rhythm.some(Boolean) ? `Busiest at ${String(peak).padStart(2, "0")}:00 UTC` : "No visits yet", d.series.map((x) => x.visitors), d.prevSeries?.visitors ?? null, delta(k.visitors, p?.visitors)),
    kpi("questions", "Questions", "Questions to the agent", int(r.turns), `${int(r.conversations)} conversations`, r.series.map((x) => x.turns), d.prevSeries?.turns ?? null, d.prevSeries ? delta(r.turns, d.prevSeries.turnsTotal) : null),
    kpi("leads", "Warm leads", "Warm leads, by last visit", int(warm.length), warm[0] ? `${warm[0].who} on top` : "None yet", leadSeries, null, null),
    kpi("spend", "API spend", c.billed === null ? "API spend (needs the OpenAI admin key)" : "API spend, billed per day", usd(spendNow), spendNow === null ? "Not connected" : c.billed === null ? "At list price" : `${usd(c.billed / spendDays)} a day`, c.series.map((x) => x.usd), null, null, c.series.map((x) => x.t), usd),
  ];

  const refTotal = d.referrers.reduce((s, x) => s + x.value, 0);
  const top = refTotal ? d.referrers.slice(0, 4) : [], rest = refTotal - top.reduce((s, x) => s + x.value, 0);
  const sources = [...top.map((x) => ({ label: x.label === "direct" ? "Direct" : x.label, pct: x.value / refTotal })), ...(rest > 0 ? [{ label: "Other", pct: rest / refTotal }] : [])];

  const countryTotal = d.countries.reduce((s, x) => s + x.value, 0);

  const sec = d.sections.length ? d.sections : d.scroll.map((s) => ({ label: `${s.pct}% down`, value: s.visits, dwell: null }));
  const most = Math.max(1, ...sec.map((s) => s.value));
  let dropAt = -1, dropBy = 0;
  sec.forEach((s, i) => { if (i && sec[i - 1].value - s.value > dropBy) { dropBy = sec[i - 1].value - s.value; dropAt = i; } });
  const upRecent = d.system.uptime.recent;
  const fails24 = upRecent.filter((u) => !u.ok && now - Date.parse(u.t) < 86_400_000).length;

  const fund = c.funds[0];
  const fundView = !fund ? { value: "–", note: c.configured.openaiBilling ? "Billing read failed" : "Needs the admin key", tone: "dim" as Tone, bar: 0 }
    : { value: fund.remaining === null ? "–" : usd(fund.remaining), tone: fundTone(fund),
      bar: Math.max(0, Math.min(1, fund.days !== null ? fund.days / 30 : fund.total && fund.remaining !== null ? fund.remaining / fund.total : 0)),
      note: fund.status === "out" ? "Out of funds" : fund.days !== null ? `${Math.round(fund.days)} days left` : fund.remaining === null ? "Enter your balance" : "No spend yet" };

  const alerts: Alert[] = [
    ...c.errors.map((e) => ({ tone: "bad" as Tone, text: e, drawer: "openai" })),
    ...c.funds.filter((f) => f.status !== "ok" && f.status !== "unknown").map((f) => ({
      tone: (f.status === "soon" ? "warn" : "bad") as Tone, drawer: f.provider,
      text: `OpenAI balance ${f.status === "out" ? "ran out" : `run out ${f.runOut ? day(f.runOut) : "soon"}`}${f.topUpBy && f.status !== "out" ? `; top up by ${day(f.topUpBy)}` : ""}`,
    })),
    ...c.providers.filter((x) => !x.key).map((x) => ({ tone: "warn" as Tone, text: `${x.provider} API key is not set`, drawer: "spend" })),
    ...(fails24 ? [{ tone: "bad" as Tone, text: `${fails24} failed health check${fails24 > 1 ? "s" : ""} in the last 24 hours`, drawer: "system" }] : []),
    ...d.leads.filter((l) => l.signals.includes("Requested a meeting")).slice(0, 3).map((l) => ({ tone: "accent" as Tone, text: `${l.who} requested a meeting`, drawer: "leads" })),
  ];

  const usageRows = (prov: string) => rows(c.usage.filter((u) => u.provider === prov).map((u) => ({
    label: `${u.feature}${u.owner ? " (you)" : ""}`, value: u.usd ?? u.calls, shown: u.usd !== null ? usd(u.usd) : `${int(u.calls)} calls`,
    sub: [u.model, u.tokensIn ? `${int(u.tokensIn)} in · ${int(u.tokensOut)} out` : "", u.chars ? `${int(u.chars)} chars` : "", u.errors ? `${u.errors} failed` : ""].filter(Boolean).join(" · "),
  })));
  const fundPara = () => {
    if (!fund) return c.errors.find((e) => e.startsWith("OpenAI")) ?? "Add OPENAI_ADMIN_KEY (with Usage read) to see billed spend and a run-out date.";
    const amt = (v: number | null) => (v === null ? "–" : usd(v));
    return [fund.note, `${amt(fund.remaining)} left`, fund.perDay !== null ? `spending ${amt(fund.perDay)} a day` : "", fund.runOut ? `runs out ${day(fund.runOut)}, top up by ${fund.topUpBy ? day(fund.topUpBy) : "then"}` : ""].filter(Boolean).join(". ") + ".";
  };
  const untouched = d.features.filter((f) => f.visitors === 0).map((f) => f.label);
  const devTotal = d.devices.reduce((s, x) => s + x.value, 0);

  const drawers: Record<string, Drawer> = {
    attention: { title: alerts.length ? "Alerts" : "All clear", sections: [{ rows: alerts.map((a) => ({ label: a.text, value: "", w: 0, tone: a.tone, href: `#${a.drawer}` })) }] },
    sources: { title: "Sources", sections: [
      { rows: rows(d.referrers.slice(0, 10), refTotal) },
      { title: "Landed on", rows: rows(d.entries.slice(0, 6)) },
      ...(d.campaigns.length ? [{ title: "Campaigns", rows: rows(d.campaigns.slice(0, 6)) }] : []),
    ] },
    where: { title: "Where", sections: [
      { rows: rows(d.countries.slice(0, 12), countryTotal) },
      { title: "Cities", rows: rows(d.points.slice(0, 8).map((x) => ({ label: x.label, value: x.value }))) },
      { title: "Organisations", rows: rows(d.orgs.slice(0, 8)) },
      { title: "Devices", rows: rows(d.devices.map((x) => ({ ...x, shown: pct(devTotal ? x.value / devTotal : null) }))) },
    ] },
    depth: { title: "How far they read", sections: [
      { rows: rows(sec.map((s) => ({ label: s.label, value: s.value, shown: pct(s.value / most), sub: s.dwell ? `${Math.round(s.dwell / 1000)} s on average` : undefined, tone: s === sec[dropAt] ? "accent" as Tone : undefined }))) },
      { title: "Features used", rows: rows(d.features.filter((f) => f.visitors > 0).slice(0, 12).map((f) => ({ label: f.label, value: f.visitors, sub: f.group.toLowerCase() }))) },
      ...(untouched.length ? [{ title: "Not used yet", para: untouched.join(", "), rows: [] }] : []),
    ] },
    agent: { title: "Agent", sections: [
      { para: `${int(r.conversations)} conversations from ${int(r.chatters)} people. First word in ${r.ttfbP50 ?? "–"} ms, finished in ${r.totalP50 !== null ? (r.totalP50 / 1000).toFixed(1) : "–"} s (p95 ${r.totalP95 !== null ? (r.totalP95 / 1000).toFixed(1) : "–"} s). Answers cost ${usd(r.costUsd)}.`, rows: [] },
      { title: "Most asked", rows: rows(r.questions.slice(0, 8).map((q) => ({ label: q.text, value: q.count, shown: q.declined ? `×${q.count} · ${q.declined} declined` : `×${q.count}`, tone: q.declined ? "warn" as Tone : undefined, href: q.sid ? `${base}/chats/${q.sid}` : undefined }))) },
      { title: "Tools", rows: rows(r.tools.slice(0, 8)) },
      { title: "Models", rows: rows(r.models.map((m) => ({ label: m.model, value: m.requests, sub: `${int(m.tokens)} tokens` }))) },
    ] },
    leads: { title: "Warm leads", sections: [{ rows: rows(d.leads.slice(0, 12).map((l) => ({ label: l.who, value: l.score, shown: String(l.score), sub: [l.company && l.company !== l.who ? l.company : null, l.place, ...l.signals.slice(0, 2)].filter(Boolean).join(" · "), tone: leadTone(l), href: `${base}/visitors/${l.id}` }))) }] },
    system: { title: "System", sections: [
      { para: `Uptime ${d.system.uptime["7d"] !== null ? `${(d.system.uptime["7d"] * 100).toFixed(2)}%` : "–"} over 7 days. Build ${d.system.commit ?? "local"}; answers on ${d.system.model}, helper ${d.system.auxModel}.`, rows: [] },
      { title: "Web vitals, p75", rows: [
        { label: "Largest paint (LCP)", value: d.system.vitals.lcp !== null ? `${(d.system.vitals.lcp / 1000).toFixed(2)} s` : "–", w: 0, tone: d.system.vitals.lcp === null ? undefined : d.system.vitals.lcp <= 2500 ? "good" : "warn" },
        { label: "Response (INP)", value: d.system.vitals.inp !== null ? `${Math.round(d.system.vitals.inp)} ms` : "–", w: 0, tone: d.system.vitals.inp === null ? undefined : d.system.vitals.inp <= 200 ? "good" : "warn" },
        { label: "Layout shift (CLS)", value: d.system.vitals.cls !== null ? d.system.vitals.cls.toFixed(3) : "–", w: 0, tone: d.system.vitals.cls === null ? undefined : d.system.vitals.cls <= 0.1 ? "good" : "warn" },
      ] },
      { title: "Browser errors", rows: rows(d.system.jsErrors.slice(0, 6).map((e) => ({ ...e, tone: "warn" as Tone }))) },
    ] },
    openai: { title: "OpenAI balance", balance: true, sections: [{ para: fundPara(), rows: [] }, { title: "Where it goes", rows: usageRows("openai") }] },
    spend: { title: "Spend", sections: [
      { para: c.billed === null ? (c.errors[0] ?? "Add OPENAI_ADMIN_KEY for exact billed spend.") : `${usd(c.billed)} billed in ${PERIOD_LABEL[d.period].toLowerCase()}. Features at list price: ${usd(c.listUsd)}; voice and read-aloud bill per audio, so they show only in the line items.`, rows: [] },
      { title: "Billed by line item", rows: rows(c.items.slice(0, 10).map((x) => ({ label: x.label, value: x.value, shown: usd(x.value) }))) },
      { title: "Providers", rows: c.providers.map((x) => ({ label: x.provider, value: `${int(x.calls)} calls`, sub: [x.key ? "key set" : "key missing", x.errors ? `${x.errors} failed` : "", x.p50Ms !== null ? `${x.p50Ms} ms typical` : ""].filter(Boolean).join(" · "), w: 0, tone: !x.key || x.errors ? "warn" as Tone : "good" as Tone })) },
    ] },
  };

  return {
    state: healthState(upRecent.map((u) => ({ ...u, ms: u.ms ?? null })), now), span: PERIOD_LABEL[d.period].toLowerCase(),
    before: { "24h": "Day before", "7d": "Week before", "30d": "30 days before", all: "" }[d.period], kpis,
    uptime: {
      pct: d.system.uptime["7d"] !== null ? (Math.floor(d.system.uptime["7d"] * 10_000) / 100).toFixed(2) : "–", // truncated: 99.996% must not read as 100
      pixels: checkGrid(upRecent, now, 24, (t) => `${clock(t)} UTC`), ticks: [clock(now - 24 * HOUR), clock(now - 12 * HOUR), "Now"],
      last: lastFailure(upRecent.filter((u) => now - Date.parse(u.t) < 24 * HOUR)),
    },
    places: d.points,
    leads: d.leads.slice(0, 5).map((l) => ({ id: l.id, who: l.who, why: l.signals[0] ?? "", score: l.score, hot: l.tier === "hot", lastSeen: l.lastSeen, href: `${base}/visitors/${l.id}` })),
    answers: { total: int(r.answers), firstWord: r.ttfbP50 === null ? "–" : int(r.ttfbP50), failed: r.errors, pixels: answerGrid(r.samples), shown: Math.min(180, r.samples.length), more: r.answers > Math.min(180, r.samples.length) },
    sources, sourcePixels: waffle(sources),
    depth: sec.slice(0, 7).map((x) => ({ label: x.label, pct: x.value / most })),
    fund: fundView,
    spend: { toDate: usd(c.month.toDate), projected: c.month.projected !== null ? usd(c.month.projected) : null },
    alerts, drawers,
  };
}

/** Pure shaping for the /admin overview (components/admin/Overview.tsx): a few graphic tiles at a glance, every
 *  detail one click away in a drawer. Turns one Dashboard into plain serializable data. No server imports (node:test). */
import { delta, PERIOD_LABEL } from "./shape.ts";
import type { Dashboard, Funds, Lead } from "./types";

export type Tone = "accent" | "good" | "warn" | "bad" | "dim";
export type Row = { label: string; value: string; sub?: string; w: number; tone?: Tone; href?: string };
export type Section = { title?: string; para?: string; rows: Row[] };
export type Drawer = { title: string; sections: Section[]; balance?: boolean; summary?: boolean };
export type Kpi = { key: string; label: string; value: string; delta: string | null; good: boolean | null; now: number[]; prev: number[] | null; title: string };
export type Seg = { label: string; pct: number; tone: number };
export type Bubble = { code: string; label: string; value: number; x: number; y: number; r: number };
export type Gauge = { key: string; label: string; value: string; note: string; pct: number; tone: Tone };
export type Alert = { tone: Tone; text: string; drawer: string };
export type Overview = {
  span: string; ticks: string[]; kpis: Kpi[];
  sources: Seg[]; bubbles: Bubble[]; funnel: { label: string; pct: number; drop: boolean }[];
  ring: (Seg & { color: Tone })[]; chats: number; leads: { ini: string; score: number; tone: Tone; who: string }[];
  uptime: { pct: string; cells: ("ok" | "bad" | "none")[] }; gauges: Gauge[];
  spend: { toDate: string; projected: string | null; bars: { v: number; label: string }[] };
  alerts: Alert[]; drawers: Record<string, Drawer>;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
/** Exact dollars: cents, "<$0.01" for dust, a dash for unknown. */
export const usd = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "–" : n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const day = (iso: string) => { const d = new Date(iso); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const signed = (d: number | null) => (d === null ? null : `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 100))}%`);

/** An SVG path through `vals` scaled to `max`, inside w×h with `pad` top and bottom; `close` fills down to the base. */
export function linePath(vals: number[], max: number, w: number, h: number, pad: number, close = false): string {
  if (!vals.length) return "";
  const m = max > 0 ? max : 1;
  const pts = vals.map((v, i) => `${(vals.length === 1 ? w / 2 : (i * w) / (vals.length - 1)).toFixed(1)} ${(h - pad - (v / m) * (h - pad * 2)).toFixed(1)}`);
  return `M ${pts.join(" L ")}${close ? ` L ${w} ${h} L 0 ${h} Z` : ""}`;
}

/** Ring segments as `pathLength=100` dash pairs (`dash`, `offset`), with a small gap between them. */
export function ringDash(parts: number[], gap = 1): { dash: string; offset: string }[] {
  const total = parts.reduce((s, p) => s + p, 0) || 1;
  let acc = 0;
  return parts.map((p) => {
    const len = (p / total) * 100, on = Math.max(0, len - (p ? gap : 0));
    const out = { dash: `${on.toFixed(2)} ${(100 - on).toFixed(2)}`, offset: (-acc).toFixed(2) };
    acc += len;
    return out;
  });
}

/** Packs circles (area ∝ value) into w×h around the largest one: each next circle takes the free spot nearest the
 *  first circle's centre, tried at 24 angles around every placed circle. Deterministic; circles that fit nowhere are left out. */
export function packBubbles(items: { code: string; label: string; value: number }[], w: number, h: number, gap = 4): Bubble[] {
  const sorted = [...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (!sorted.length) return [];
  const k = (Math.min(w, h) * 0.42) / Math.sqrt(sorted[0].value);
  const placed: Bubble[] = [];
  const c0 = { x: w * 0.36, y: h / 2 };
  for (const it of sorted) {
    const r = Math.max(5, k * Math.sqrt(it.value));
    if (!placed.length) { placed.push({ ...it, x: c0.x, y: c0.y, r }); continue; }
    let best: { x: number; y: number; d: number } | null = null;
    for (const p of placed) {
      for (let a = 0; a < 24; a++) {
        const t = (a / 24) * Math.PI * 2, dist = p.r + r + gap;
        const x = p.x + Math.cos(t) * dist, y = p.y + Math.sin(t) * dist;
        if (x - r < 0 || x + r > w || y - r < 0 || y + r > h) continue;
        if (placed.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + r + gap - 0.01)) continue;
        const d = Math.hypot(x - c0.x, y - c0.y);
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    if (best) placed.push({ ...it, x: best.x, y: best.y, r });
  }
  return placed;
}

/** `n` cells over the recent health checks: a cell is bad if any check in it failed. */
export function uptimeCells(recent: { ok: boolean }[], n = 42): ("ok" | "bad" | "none")[] {
  if (!recent.length) return Array<"none">(n).fill("none");
  const per = recent.length / n;
  return Array.from({ length: n }, (_, i) => {
    const chunk = recent.slice(Math.floor(i * per), Math.floor((i + 1) * per));
    return chunk.length ? (chunk.every((c) => c.ok) ? "ok" : "bad") : "none";
  });
}

/** Two-letter initials for a lead's ring. */
export const initials = (who: string) => who.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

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
  const hour = d.bucket === "hour";
  const tick = (iso: string) => { const t = new Date(iso); return hour ? `${String(t.getUTCHours()).padStart(2, "0")}:00` : day(iso); };
  const step = Math.max(1, Math.floor(d.series.length / 4));
  const ticks = d.series.filter((_, i) => i % step === 0 || i === d.series.length - 1).map((s) => tick(s.t)).slice(-5);
  const warm = d.leads.filter((l) => l.tier !== "cool");
  const leadSeries = d.series.map((s, i) => {
    const from = Date.parse(s.t), to = i + 1 < d.series.length ? Date.parse(d.series[i + 1].t) : Infinity;
    return warm.filter((l) => { const t = Date.parse(l.lastSeen); return t >= from && t < to; }).length;
  });
  const spendNow = c.billed ?? (c.usage.length ? c.listUsd : null);

  const kpis: Kpi[] = [
    { key: "people", label: "People", value: int(k.visitors), delta: signed(delta(k.visitors, p?.visitors)), good: true, now: d.series.map((s) => s.visitors), prev: d.prevSeries?.visitors ?? null, title: "People" },
    { key: "questions", label: "Questions", value: int(r.turns), delta: signed(d.prevSeries ? delta(r.turns, d.prevSeries.turnsTotal) : null), good: true, now: r.series.map((s) => s.turns), prev: d.prevSeries?.turns ?? null, title: "Questions to the agent" },
    { key: "leads", label: "Warm leads", value: int(warm.length), delta: null, good: true, now: leadSeries, prev: null, title: "Warm leads, by last visit" },
    { key: "spend", label: "API spend", value: usd(spendNow), delta: null, good: false, now: c.series.map((s) => s.usd), prev: null, title: c.billed === null ? "API spend (needs the OpenAI admin key)" : "API spend, billed per day" },
  ];
  for (const x of kpis) if (x.delta && x.delta.startsWith("−")) x.good = x.key === "spend"; // less spend is good, less of anything else is not

  const refTotal = d.referrers.reduce((s, x) => s + x.value, 0);
  const top3 = d.referrers.slice(0, 3), rest = refTotal - top3.reduce((s, x) => s + x.value, 0);
  const sources: Seg[] = [...top3.map((x, i) => ({ label: x.label, pct: refTotal ? x.value / refTotal : 0, tone: i })), ...(rest > 0 ? [{ label: "Other", pct: rest / refTotal, tone: 3 }] : [])];

  const countryTotal = d.countries.reduce((s, x) => s + x.value, 0);
  const bubbles = packBubbles(d.countries.slice(0, 8).map((x) => ({ code: x.label.length <= 3 ? x.label : x.label.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(), label: x.label, value: x.value })), 240, 132);

  const sec = d.sections.length ? d.sections : d.scroll.map((s) => ({ label: `${s.pct}% down`, value: s.visits, dwell: null }));
  const top = Math.max(1, ...sec.map((s) => s.value));
  let dropAt = -1, dropBy = 0;
  sec.forEach((s, i) => { if (i && sec[i - 1].value - s.value > dropBy) { dropBy = sec[i - 1].value - s.value; dropAt = i; } });
  const funnel = sec.slice(0, 6).map((s, i) => ({ label: s.label, pct: s.value / top, drop: i === dropAt }));

  const answered = Math.max(0, r.answers - r.cached - r.declines - r.errors);
  const ringParts: [string, number, Tone][] = [["answered", answered, "accent"], ["from cache", r.cached, "dim"], ["declined", r.declines, "warn"], ["failed", r.errors, "bad"]];
  const ringTotal = ringParts.reduce((s, x) => s + x[1], 0) || 1;

  const upRecent = d.system.uptime.recent;
  const fails24 = upRecent.filter((u) => !u.ok && now - Date.parse(u.t) < 86_400_000).length;

  const gauges: Gauge[] = (["openai", "elevenlabs"] as const).map((prov) => {
    const f = c.funds.find((x) => x.provider === prov);
    const label = prov === "openai" ? "OpenAI balance" : "ElevenLabs credits";
    if (!f) return { key: prov, label, value: "–", note: prov === "openai" ? (c.configured.openaiBilling ? "billing read failed" : "needs admin key") : "needs API key", pct: 0, tone: "dim" };
    const share = f.total && f.remaining !== null ? Math.max(0, Math.min(1, f.remaining / f.total)) : 0;
    const note = f.status === "out" ? "out of funds" : f.lastsToReset ? "lasts until reset" : f.days !== null ? `${Math.round(f.days)} days left` : f.remaining === null ? "enter your balance" : "no spend yet";
    return { key: prov, label, value: f.remaining === null ? "–" : f.unit === "usd" ? usd(f.remaining) : int(f.remaining), note, pct: share, tone: fundTone(f) };
  });

  const alerts: Alert[] = [
    ...c.errors.map((e) => ({ tone: "bad" as Tone, text: e, drawer: e.startsWith("ElevenLabs") ? "elevenlabs" : "openai" })),
    ...c.funds.filter((f) => f.status !== "ok" && f.status !== "unknown").map((f) => ({
      tone: (f.status === "soon" ? "warn" : "bad") as Tone, drawer: f.provider,
      text: `${f.provider === "openai" ? "OpenAI balance" : "ElevenLabs credits"} ${f.status === "out" ? "ran out" : `run out ${f.runOut ? day(f.runOut) : "soon"}`}${f.topUpBy && f.status !== "out" ? `; top up by ${day(f.topUpBy)}` : ""}`,
    })),
    ...c.providers.filter((x) => !x.key && x.provider !== "elevenlabs").map((x) => ({ tone: "warn" as Tone, text: `${x.provider} API key is not set`, drawer: "spend" })),
    ...(fails24 ? [{ tone: "bad" as Tone, text: `${fails24} failed health check${fails24 > 1 ? "s" : ""} in the last 24 hours`, drawer: "system" }] : []),
    ...d.leads.filter((l) => l.signals.includes("Requested a meeting")).slice(0, 3).map((l) => ({ tone: "accent" as Tone, text: `${l.who} requested a meeting`, drawer: "leads" })),
  ];

  const usageRows = (prov: string) => rows(c.usage.filter((u) => u.provider === prov).map((u) => ({
    label: `${u.feature}${u.owner ? " (you)" : ""}`, value: u.usd ?? u.calls, shown: u.usd !== null ? usd(u.usd) : `${int(u.calls)} calls`,
    sub: [u.model, u.tokensIn ? `${int(u.tokensIn)} in · ${int(u.tokensOut)} out` : "", u.chars ? `${int(u.chars)} chars` : "", u.errors ? `${u.errors} failed` : ""].filter(Boolean).join(" · "),
  })));
  const fundPara = (prov: string) => {
    const f = c.funds.find((x) => x.provider === prov);
    if (!f) return c.errors.find((e) => e.toLowerCase().startsWith(prov === "openai" ? "openai" : "elevenlabs")) ?? (prov === "openai" ? "Add OPENAI_ADMIN_KEY (with Usage read) to see billed spend and a run-out date." : "Add ELEVENLABS_API_KEY to track credits.");
    const amt = (v: number | null) => (v === null ? "–" : f.unit === "usd" ? usd(v) : `${int(v)} credits`);
    return [f.note, `${amt(f.remaining)} left`, f.perDay !== null ? `spending ${amt(f.perDay)} a day` : "", f.lastsToReset && f.resetAt ? `lasts until the reset on ${day(f.resetAt)}` : f.runOut ? `runs out ${day(f.runOut)}, top up by ${f.topUpBy ? day(f.topUpBy) : "then"}` : "", f.resetAt && !f.lastsToReset ? `resets ${day(f.resetAt)}` : ""].filter(Boolean).join(". ") + ".";
  };
  const untouched = d.features.filter((f) => f.visitors === 0).map((f) => f.label);
  const devTotal = d.devices.reduce((s, x) => s + x.value, 0);

  const drawers: Record<string, Drawer> = {
    attention: { title: alerts.length ? "Needs you" : "All clear", summary: true, sections: [{ rows: alerts.map((a) => ({ label: a.text, value: "", w: 0, tone: a.tone, href: `#${a.drawer}` })) }] },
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
      { rows: rows(sec.map((s) => ({ label: s.label, value: s.value, shown: pct(s.value / top), sub: s.dwell ? `${Math.round(s.dwell / 1000)} s on average` : undefined, tone: s === sec[dropAt] ? "accent" as Tone : undefined }))) },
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
    openai: { title: "OpenAI balance", balance: true, sections: [{ para: fundPara("openai"), rows: [] }, { title: "Where it goes", rows: usageRows("openai") }] },
    elevenlabs: { title: "ElevenLabs credits", sections: [{ para: fundPara("elevenlabs"), rows: [] }, { title: "Where it goes", rows: usageRows("elevenlabs") }] },
    spend: { title: "Spend", sections: [
      { para: c.billed === null ? (c.errors[0] ?? "Add OPENAI_ADMIN_KEY for exact billed spend.") : `${usd(c.billed)} billed in ${PERIOD_LABEL[d.period].toLowerCase()}. Features at list price: ${usd(c.listUsd)}; voice and read-aloud bill per audio, so they show only in the line items.`, rows: [] },
      { title: "Billed by line item", rows: rows(c.items.slice(0, 10).map((x) => ({ label: x.label, value: x.value, shown: usd(x.value) }))) },
      { title: "Providers", rows: c.providers.map((x) => ({ label: x.provider, value: `${int(x.calls)} calls`, sub: [x.key ? "key set" : "key missing", x.errors ? `${x.errors} failed` : "", x.p50Ms !== null ? `${x.p50Ms} ms typical` : ""].filter(Boolean).join(" · "), w: 0, tone: !x.key || x.errors ? "warn" as Tone : "good" as Tone })) },
    ] },
  };

  return {
    span: PERIOD_LABEL[d.period].toLowerCase(), ticks, kpis, sources, bubbles, funnel,
    ring: ringParts.map(([label, v, color], i) => ({ label, pct: v / ringTotal, tone: i, color })), chats: r.conversations,
    leads: d.leads.slice(0, 5).map((l) => ({ ini: initials(l.who), score: l.score, tone: leadTone(l), who: l.who })),
    uptime: { pct: d.system.uptime["7d"] !== null ? `${(d.system.uptime["7d"] * 100).toFixed(2)}%` : "–", cells: uptimeCells(upRecent) },
    gauges,
    spend: { toDate: usd(c.month.toDate), projected: c.month.projected !== null ? usd(c.month.projected) : null, bars: c.series.slice(-14).map((s) => ({ v: s.usd, label: `${day(s.t)} ${usd(s.usd)}` })) },
    alerts, drawers,
  };
}

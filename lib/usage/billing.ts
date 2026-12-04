import "server-only";
import { unstable_cache } from "next/cache";
import { adminClient } from "@/lib/supabase-server";
import { callCost } from "@/lib/agent/pricing";
import type { Costs, Funds, ProviderHealth, Ranked, UsageRow } from "@/lib/analytics/types";
import { balanceSince, burnRate, monthProjection, runway, type Daily } from "./runway";

/* The dashboard's "Costs & APIs" reads. Exact $ comes from the providers' billing APIs (OpenAI Costs API with an admin
 * key; ElevenLabs subscription), exact token counts from api_usage. Each piece degrades to empty on its own. */

const DAY = 86_400_000;
/** site_content key holding the OpenAI balance the owner entered: JSON { usd, at }. Never embedded (see rag-actions). */
export const OPENAI_BALANCE_KEY = "costs.openai_balance";
type Bucket = { t: string; total: number; items: Record<string, number> };

/** Daily OpenAI spend by line item since `startSec` (Costs API, admin key). Cached 15 min: it updates a few times a day. */
const openaiCostDays = unstable_cache(async (startSec: number): Promise<Bucket[]> => {
  const out: Bucket[] = [];
  let page: string | undefined;
  for (let i = 0; i < 10; i++) { // 10 pages × 180 days is far past any period we ask for
    const q = new URLSearchParams({ start_time: String(startSec), bucket_width: "1d", limit: "180" });
    q.append("group_by", "line_item");
    if (page) q.set("page", page);
    const res = await fetch(`https://api.openai.com/v1/organization/costs?${q}`, {
      headers: { Authorization: `Bearer ${process.env.OPENAI_ADMIN_KEY}` }, signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`OpenAI Costs API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { data?: { start_time: number; results?: { amount?: { value?: number }; line_item?: string | null }[] }[]; has_more?: boolean; next_page?: string };
    for (const b of j.data ?? []) {
      const items: Record<string, number> = {};
      for (const r of b.results ?? []) { const k = r.line_item || "other"; items[k] = (items[k] ?? 0) + Number(r.amount?.value ?? 0); }
      out.push({ t: new Date(b.start_time * 1000).toISOString(), total: Object.values(items).reduce((s, v) => s + v, 0), items });
    }
    if (!j.has_more || !j.next_page) break;
    page = j.next_page;
  }
  return out;
}, ["openai-costs"], { revalidate: 900 });

/** ElevenLabs credits for the current cycle (exact, from the subscription). Cached 15 min. */
const elevenlabsCredits = unstable_cache(async () => {
  const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`ElevenLabs subscription ${res.status}`);
  const s = (await res.json()) as { character_count: number; character_limit: number; next_character_count_reset_unix?: number; tier?: string };
  return { used: s.character_count, limit: s.character_limit, resetAt: s.next_character_count_reset_unix ? s.next_character_count_reset_unix * 1000 : null, tier: s.tier ?? null };
}, ["elevenlabs-credits"], { revalidate: 900 });

/** The OpenAI balance the owner last entered, or null. */
async function openaiBalance(): Promise<{ usd: number; at: number } | null> {
  const { data } = await adminClient().from("site_content").select("value").eq("key", OPENAI_BALANCE_KEY).maybeSingle();
  try { const v = JSON.parse(String(data?.value)) as { usd?: unknown; at?: unknown }; return typeof v.usd === "number" && typeof v.at === "number" ? { usd: v.usd, at: v.at } : null; } catch { return null; }
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);

/** Everything the Costs & APIs section shows for a window starting at `since` (null = all time). */
export async function getCosts(since: Date | null, until: Date, now = Date.now()): Promise<Costs> {
  const hasAdmin = !!process.env.OPENAI_ADMIN_KEY, hasEleven = !!process.env.ELEVENLABS_API_KEY;
  const balance = await openaiBalance().catch(() => null);
  const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
  // one Costs API read covers the period, this month, the 7-day burn and the balance anchor (capped at 180 days)
  const fetchFrom = Math.max(now - 180 * DAY, Math.min(since?.getTime() ?? 0, monthStart, now - 8 * DAY, balance?.at ?? now));
  const startSec = Math.floor(fetchFrom / DAY) * 86_400;

  const errors: string[] = [];
  /** Logs a failed billing read and keeps a plain-words reason for the dashboard. */
  const fail = (who: string) => (e: unknown) => {
    const m = e instanceof Error ? e.message : String(e);
    console.warn("[usage]", m);
    const scope = /Missing scopes: ([\w.]+)/.exec(m)?.[1];
    errors.push(scope ? `${who} key is missing the ${scope} permission` : /\b401\b/.test(m) ? `${who} key was rejected` : `${who} billing read failed`);
    return null;
  };
  const [days, credits, raw] = await Promise.all([
    hasAdmin ? openaiCostDays(startSec).catch(fail("OpenAI admin")) : null,
    hasEleven ? elevenlabsCredits().catch(fail("ElevenLabs")) : null,
    (async () => {
      const { data, error } = await adminClient().rpc("admin_api_usage", { p_since: since?.toISOString() ?? null, p_until: until.toISOString() });
      if (error) { console.warn("[usage] admin_api_usage unavailable:", error.message); return []; }
      return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    })(),
  ]);

  const inPeriod = (days ?? []).filter((d) => !since || Date.parse(d.t) >= Math.floor(since.getTime() / DAY) * DAY);
  const items = new Map<string, number>();
  for (const d of inPeriod) for (const [k, v] of Object.entries(d.items)) items.set(k, (items.get(k) ?? 0) + v);
  const daily: Daily[] = (days ?? []).map((d) => ({ t: d.t, v: d.total }));
  const perDay = days ? burnRate(daily, now) : null;

  const funds: Funds[] = [];
  if (days) {
    const remaining = balance ? balanceSince(balance.usd, balance.at, daily) : null;
    funds.push({ provider: "openai", unit: "usd", total: balance?.usd ?? null, ...runway(remaining, perDay, now), resetAt: null, anchorAt: balance ? new Date(balance.at).toISOString() : null,
      note: balance ? null : "Enter your current OpenAI balance to get a run-out date (OpenAI has no balance API)." });
  }
  if (credits) {
    // credits used this cycle / days into the cycle (cycles are monthly; the start is the reset minus a month)
    const start = credits.resetAt ? new Date(credits.resetAt).setUTCMonth(new Date(credits.resetAt).getUTCMonth() - 1) : null;
    const elapsed = start ? Math.max(1, (now - start) / DAY) : null;
    funds.push({ provider: "elevenlabs", unit: "credits", total: credits.limit, ...runway(credits.limit - credits.used, elapsed ? credits.used / elapsed : null, now, { resetAt: credits.resetAt }),
      resetAt: credits.resetAt ? new Date(credits.resetAt).toISOString() : null, anchorAt: null, note: credits.tier ? `${credits.tier} plan` : null });
  }

  const usage: UsageRow[] = raw.map((r) => {
    const model = String(r.model ?? ""), tIn = num(r.tokens_in), tOut = num(r.tokens_out), tC = num(r.tokens_cached);
    return {
      provider: String(r.provider), feature: String(r.feature), model, owner: r.owner === true, calls: num(r.calls), errors: num(r.errors),
      tokensIn: tIn, tokensOut: tOut, tokensCached: tC, chars: num(r.chars), usd: tIn || tOut ? callCost(model, tIn, tOut, tC) : null,
    };
  });
  const providers: ProviderHealth[] = (["openai", "elevenlabs", "resend"] as const).map((p) => {
    const rs = raw.filter((r) => r.provider === p);
    const calls = rs.reduce((s, r) => s + num(r.calls), 0);
    const latest = (k: string) => rs.map((r) => r[k] as string | null).filter(Boolean).sort().pop() ?? null;
    const weighted = rs.filter((r) => r.p50_ms != null);
    const w = weighted.reduce((s, r) => s + num(r.calls), 0);
    return {
      provider: p, key: !!process.env[{ openai: "OPENAI_API_KEY", elevenlabs: "ELEVENLABS_API_KEY", resend: "RESEND_API_KEY" }[p]],
      calls, errors: rs.reduce((s, r) => s + num(r.errors), 0),
      p50Ms: w ? Math.round(weighted.reduce((s, r) => s + num(r.p50_ms) * num(r.calls), 0) / w) : null, // call-weighted, across models
      lastOk: latest("last_ok"), lastErr: latest("last_err"),
    };
  });

  const month = days ? monthProjection(daily, now, perDay) : { toDate: null, projected: null };
  const ranked: Ranked[] = [...items].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  return {
    configured: { openaiBilling: hasAdmin, elevenlabs: hasEleven },
    billed: days ? inPeriod.reduce((s, d) => s + d.total, 0) : null,
    series: inPeriod.map((d) => ({ t: d.t, usd: d.total })), items: ranked, month, funds, usage,
    listUsd: usage.reduce((s, u) => s + (u.usd ?? 0), 0), providers, errors,
  };
}

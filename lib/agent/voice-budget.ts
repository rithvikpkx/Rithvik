/** Per-conversation budgets for voice-mode tools. /api/voice/tool screens one call per request, so the per-step caps in
 *  tools.ts never trip in voice; instead each classed call is counted against its class for this voice conversation
 *  (keyed by the server-minted live id, `lid`), plus a 10-second burst cap and, for the costly classes, an hourly cap
 *  per IP. The counting itself is rate_limit_hits buckets (lib/rate-limit.ts); this module only decides which.
 *  Pure (no "@/" imports) so node:test can load it. */

/** A tool's budget class. Tools that don't exist yet are listed so their budget is decided in one place. */
export type BudgetClass = "art" | "code" | "draw" | "cal" | "note" | "tour" | "resume" | "fx";

/** One class's caps: per voice conversation, and optionally per IP-hour and per hour site-wide. */
export type ClassCaps = { tools: readonly string[]; perSession: number; perIpHour?: number; perHourSite?: number };

export const CAPS: Record<BudgetClass, ClassCaps> = {
  art: { tools: ["render_artifact"], perSession: 4 },
  code: { tools: ["read_code", "show_code"], perSession: 6, perIpHour: 20 },
  // show_xray counts here because its pipeline view draws on the whiteboard
  draw: { tools: ["draw_diagram", "show_xray"], perSession: 3, perIpHour: 6, perHourSite: 60 },
  cal: { tools: ["check_availability", "suggest_times"], perSession: 6 },
  note: { tools: ["remember_visitor"], perSession: 6 },
  tour: { tools: ["start_tour", "show_each"], perSession: 6 },
  // a resume walk costs a cached read and some speech, no outside API: its own class, so pointing at single lines for
  // a recruiter neither spends the code budget nor is refused once the code budget is spent; no hourly cap needed
  resume: { tools: ["show_resume"], perSession: 6 },
  // operate plus every other side effect: any tool not named elsewhere and not FREE lands here
  fx: { tools: ["operate"], perSession: 40 },
};

/** Tools never counted: cheap ones answered or applied locally, and forget_me, which must always work (it only erases
 *  the visitor's own memory, and the 120 calls per IP-hour backstop still bounds it). */
export const FREE: ReadonlySet<string> = new Set(["local_time", "tour_control", "set_copilot", "forget_me"]);

/** The conversation window. It must stay the same for a bucket forever: the RPC prunes by the window it is given. */
export const SESSION_WINDOW_S = 660; // the 10-minute session cap plus slack
/** The burst cap every classed call also passes: at most this many in BURST_WINDOW_S. */
export const BURST_CAP = 8; // "open the resume, put it left, open his project beside it" is already 4
export const BURST_WINDOW_S = 10;
/** Site-wide ceiling for the per-conversation and burst buckets: a backstop only (the 3 voice sessions per IP-hour
 *  and 30 site-wide already bound them). */
export const SITE_CAP = 5000;
/** The live-id registry: one hit per minted id, in the conversation window. */
export const LID_BUCKET = "live-lid";
/** The refusal the voice says aloud when a budget is spent. */
export const BUDGET_REFUSAL = "Rejected: that's enough of those for this conversation.";

/** The refusal for a burst: it passes in seconds, so it must not sound final (the voice then dropped every request). */
export const BURST_REFUSAL = "Rejected: too many actions at once, so this one did not run. Tell the visitor it didn't go through and to ask again in a few seconds.";

/** The budget class of a tool, or null for a FREE one. Unknown names count as side effects (fx), so a new tool is
 *  budgeted until someone decides otherwise. */
export function budgetClass(name: string): BudgetClass | null {
  if (FREE.has(name)) return null;
  for (const c of Object.keys(CAPS) as BudgetClass[]) if (CAPS[c].tools.includes(name)) return c;
  return "fx";
}

/** One rate-limit check for the route: bucket, whose key ("session" = the live id, "ip" = the client key), the cap
 *  for that key, the site-wide cap and the window. */
export type BudgetCheck = { bucket: string; keyBy: "session" | "ip"; cap: number; global: number; windowS: number };

/** The checks a call of class `c` must pass, in the order the route runs them, one at a time, stopping at the first
 *  refusal: the RPC records every hit it allows, so a check run beside (or after) a refusal spends budget on a call that
 *  never ran. The 10-second burst goes first (cheapest to lose), then this conversation's cap, and the hourly IP cap
 *  last, so one conversation's refused calls can't use up the next one's hour. An unregistered (forged, expired or
 *  missing) live id falls back to half the per-conversation caps keyed by IP, so forging an id only buys stricter limits. */
export function budgetChecks(c: BudgetClass, registered: boolean): BudgetCheck[] {
  const k = CAPS[c], keyBy = registered ? "session" : "ip";
  const checks: BudgetCheck[] = [
    { bucket: "vt-burst", keyBy, cap: BURST_CAP, global: SITE_CAP, windowS: BURST_WINDOW_S },
    { bucket: `vt-${c}`, keyBy, cap: registered ? k.perSession : Math.max(1, Math.floor(k.perSession / 2)), global: SITE_CAP, windowS: SESSION_WINDOW_S },
  ];
  if (k.perIpHour) checks.push({ bucket: `vt-${c}-ip`, keyBy: "ip", cap: k.perIpHour, global: k.perHourSite ?? SITE_CAP, windowS: 3600 });
  return checks;
}

/** True for a well-formed live id (a v4-style UUID as crypto.randomUUID makes); anything else is never looked up. */
export const isLiveId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);

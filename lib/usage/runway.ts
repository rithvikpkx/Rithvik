/** Pure balance and run-out math for the "Costs & APIs" dashboard section. No I/O, so it tests under plain node. */

const DAY = 86_400_000;
export type Daily = { t: string; v: number }; // t = UTC day start (ISO), v = amount spent that day
export type RunwayStatus = "ok" | "soon" | "urgent" | "out" | "unknown";
export type Runway = {
  remaining: number | null; perDay: number | null; days: number | null;
  runOut: string | null; topUpBy: string | null; status: RunwayStatus;
  /** Credits that reset (ElevenLabs): true when they last until the reset, so no top-up is needed. */
  lastsToReset: boolean | null;
};

const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;

/** Average daily spend over the last `n` full UTC days (today is partial, so it is left out). Null with no data. */
export function burnRate(daily: Daily[], now: number, n = 7): number | null {
  const today = dayStart(now), from = today - n * DAY;
  const days = daily.filter((d) => { const t = Date.parse(d.t); return t >= from && t < today; });
  if (!days.length) return null;
  return days.reduce((s, d) => s + d.v, 0) / n; // missing days spent nothing, so divide by n, not by days.length
}

/** Balance now = the balance the owner entered at `at`, minus what was spent since. The anchor day's spend is counted
 *  only for the part of the day after `at` (the provider reports whole days), so the error is under one day's spend. */
export function balanceSince(balance: number, at: number, daily: Daily[]): number {
  const anchorDay = dayStart(at);
  let spent = 0;
  for (const d of daily) {
    const t = Date.parse(d.t);
    if (t > anchorDay) spent += d.v;
    else if (t === anchorDay) spent += d.v * (1 - (at - anchorDay) / DAY);
  }
  return balance - spent;
}

/** When `remaining` runs out at `perDay`, and the date to top up by (`bufferDays` earlier). With `resetAt`, credits
 *  that last until the reset need no top-up. */
export function runway(remaining: number | null, perDay: number | null, now: number, opts: { resetAt?: number | null; bufferDays?: number } = {}): Runway {
  const buffer = opts.bufferDays ?? 3;
  const base: Runway = { remaining, perDay, days: null, runOut: null, topUpBy: null, status: "unknown", lastsToReset: null };
  if (remaining === null) return base;
  if (remaining <= 0) return { ...base, days: 0, runOut: new Date(now).toISOString(), topUpBy: new Date(now).toISOString(), status: "out" };
  if (!perDay || perDay <= 0) return { ...base, lastsToReset: opts.resetAt ? true : null };
  const days = remaining / perDay;
  const out = now + days * DAY;
  const lastsToReset = opts.resetAt ? out >= opts.resetAt : null;
  const status: RunwayStatus = lastsToReset ? "ok" : days <= buffer ? "urgent" : days <= 14 ? "soon" : "ok";
  return { ...base, days, runOut: new Date(out).toISOString(), topUpBy: new Date(Math.max(now, out - buffer * DAY)).toISOString(), status, lastsToReset };
}

/** Spend so far this UTC month, and the month-end total if the recent daily rate holds. */
export function monthProjection(daily: Daily[], now: number, perDay: number | null): { toDate: number; projected: number | null } {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  const toDate = daily.filter((x) => Date.parse(x.t) >= start).reduce((s, x) => s + x.v, 0);
  return { toDate, projected: perDay === null ? null : toDate + perDay * ((end - now) / DAY) };
}

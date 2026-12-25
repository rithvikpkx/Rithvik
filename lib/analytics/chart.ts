/** A time series as a pixel column chart with its axis labels (pure; used by /admin and /status). Times are UTC. */
import { columns, merge, type Pixels } from "../pixel.ts";

const DAY = 86_400_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const int = (n: number) => Math.round(n).toLocaleString("en-US");
/** "Nov 9" (UTC). */
export const day = (t: number | string) => { const d = new Date(t); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
/** "14:05" (UTC). */
export const clock = (t: number | string) => new Date(t).toISOString().slice(11, 16);

export type Chart = Pixels & { /** top, middle, bottom */ axis: string[]; ticks: string[] };

/** Buckets are merged until they fit `width` columns, so a week of hours becomes two-hour columns.
 *  shortcut: merging adds up per-bucket visitors, so someone active in both halves counts twice in that column (the
 *  headline number is exact); ask SQL for the merged bucket if that ever matters. */
export function timeChart({ times, now, prev, rows = 32, width = 84, fmt = int }: {
  times: (string | number)[]; now: number[]; prev?: number[] | null; rows?: number; width?: number; fmt?: (n: number) => string;
}): Chart {
  const k = Math.max(1, Math.ceil(now.length / width));
  const v = merge(now, k), p = prev ? merge(prev.slice(0, now.length), k) : null;
  const at = v.map((_, i) => +new Date(times[i * k]));
  const step = times.length > 1 ? +new Date(times[1]) - +new Date(times[0]) : DAY;
  const oneDay = step < DAY && step * now.length <= DAY;
  const label = (i: number) => (oneDay ? clock(at[i]) : day(at[i]));
  const full = (i: number) => (step >= DAY ? day(at[i]) : `${oneDay ? "" : `${day(at[i])}, `}${clock(at[i])} UTC`);
  const px = columns({ now: v, prev: p, rows, width, tips: v.map((n, i) => [fmt(n), `${full(i)}${p ? ` · ${fmt(p[i] ?? 0)} before` : ""}`]) });
  const quarters = [...new Set([0, 0.25, 0.5, 0.75].map((q) => Math.floor(q * v.length)))].filter((i) => i < v.length - 1);
  const ends = [fmt(px.top), fmt(0)], mid = fmt(px.top / 2); // a top of 1 has no whole middle: leave it out rather than repeat "1"
  return { ...px, axis: [ends[0], ends.includes(mid) ? "" : mid, ends[1]], ticks: [...quarters.map(label), "Now"] };
}

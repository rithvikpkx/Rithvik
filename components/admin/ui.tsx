/** Small server-safe building blocks for the pixel dashboards: cards, bars, inline squares, icons, relative times. */
import type { ReactNode } from "react";
import { hash32 } from "@/lib/analytics/strips";
import { COLORS, sigilCells } from "@/lib/pixel";

const PATHS: Record<string, string> = {
  overview: "M2.5 2.5h11v11h-11zM8 2.5v11M8 8h5.5",
  people: "M8 8a2.6 2.6 0 1 0 0-5.2A2.6 2.6 0 0 0 8 8zM3 13.5c.7-2.3 2.6-3.4 5-3.4s4.3 1.1 5 3.4",
  chat: "M2.5 3h11v8H7l-3 2.5V11H2.5z",
  music: "M6 12V3.5l7-1.2v8.2M6 12a1.8 1.8 0 1 1-3.6 0A1.8 1.8 0 0 1 6 12zM13 10.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z",
  pulse: "M1.5 8h3l2-4.5 3 9 2-4.5h3",
  bell: "M4 11V7a4 4 0 0 1 8 0v4l1 1.2H3zM6.8 14.2h2.4",
  globe: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM2 8h12M8 2c2.2 2 2.2 10 0 12M8 2c-2.2 2-2.2 10 0 12",
  ask: "M4 4l5 4-5 4M9.5 12.5H13",
  star: "M8 2.5l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11.2 4.6 13l.7-3.8L2.5 6.5 6.3 6z",
  coin: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v6M9.8 6.2c-1-.9-3.6-.7-3.6.6 0 1.6 3.6.8 3.6 2.4 0 1.3-2.6 1.5-3.6.6",
  link: "M6.5 9.5l3-3M7 5l1.5-1.5a2.5 2.5 0 0 1 4 4L11 9M9 11l-1.5 1.5a2.5 2.5 0 0 1-4-4L5 7",
  resume: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
  mail: "M2.5 4h11v8h-11zM2.5 4.5l5.5 4 5.5-4",
  flag: "M4 14V2.5M4 3h7.5L9.9 5.6 11.5 8H4",
  find: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM10.5 10.5l3 3",
  x: "M4 4l8 8M12 4l-8 8",
  read: "M2.5 4h11M2.5 8h7M2.5 12h4",
  bolt: "M9 1.8L3.5 9H8l-1 5.2L12.5 7H8z",
  id: "M2.5 3.5h11v9h-11zM5 6.5h2.5M5 9.5h6",
  book: "M8 4.2C6.5 3 4.5 2.7 2.5 2.8v9.4c2 0 4 .2 5.5 1.3 1.5-1.1 3.5-1.3 5.5-1.3V2.8c-2-.1-4 .2-5.5 1.4zM8 4.2v9.3",
  bulb: "M6.2 12.4h3.6M6.7 14.2h2.6M8 1.9a4.2 4.2 0 0 0-2.5 7.6c.5.4.7.8.7 1.3h3.6c0-.5.2-.9.7-1.3A4.2 4.2 0 0 0 8 1.9z",
  play: "M5 3.2v9.6L12.5 8z",
  mic: "M8 2.2a1.9 1.9 0 0 0-1.9 1.9v3.4a1.9 1.9 0 0 0 3.8 0V4.1A1.9 1.9 0 0 0 8 2.2zM3.8 7.4a4.2 4.2 0 0 0 8.4 0M8 11.6v2.2",
  say: "M3 6v4h2.5L9 12.8V3.2L5.5 6zM11.3 6a3 3 0 0 1 0 4",
};

/** A 16px line icon in currentColor (decorative unless `label`). */
export function Ico({ name, label }: { name: string; label?: string }) {
  return <svg className="ico" viewBox="0 0 16 16" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}><path d={PATHS[name] ?? PATHS.read} /></svg>;
}

/** A card: icon, title, whatever sits at the right of its header, then the figure. `span` = columns of 12. */
export function Card({ icon, title, aside, span = 12, children }: { icon?: string; title?: string; aside?: ReactNode; span?: 3 | 4 | 5 | 6 | 7 | 8 | 12; children: ReactNode }) {
  return (
    <section className={`card s${span}`} aria-label={title}>
      {(title || aside) && <header>{icon && <Ico name={icon} />}{title && <h2>{title}</h2>}{aside}</header>}
      {children}
    </section>
  );
}

/** A coloured square for a legend or a status line. */
export const Sq = ({ t }: { t: string }) => <i className="sq" style={{ background: COLORS[+t] }} aria-hidden="true" />;

/** A share as `n` squares (CSS only, so long lists stay cheap). */
export function Bar({ v, n = 12, tone = "4" }: { v: number; n?: number; tone?: string }) {
  const on = v > 0 ? Math.max(1, Math.round(Math.min(1, v) * n)) : 0;
  return <span className="bar" aria-hidden="true" style={{ width: n * 8 - 2, background: `linear-gradient(90deg, ${COLORS[+tone]} ${on * 8}px, ${COLORS[1]} 0)` }} />;
}

/** Inline squares for list rows, as one crisp SVG (a canvas per row would be wasteful). */
export function Mini({ cells, cols, size = 5, label }: { cells: string; cols: number; size?: number; label?: string }) {
  const rows = Math.ceil(cells.length / cols), p = size + 1, w = cols * p - 1, h = rows * p - 1;
  return (
    <svg className="mini" width={w} height={h} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {[...cells].map((v, i) => v !== "." && <rect key={i} x={(i % cols) * p} y={Math.floor(i / cols) * p} width={size} height={size} fill={COLORS[+v]} />)}
    </svg>
  );
}

/** A visitor's face: five by five mirrored squares from their id. */
export const Sigil = ({ id, size = 6, known = false }: { id: string; size?: number; known?: boolean }) => <Mini cells={sigilCells(hash32(id), known)} cols={5} size={size} />;

/** What will appear here, and when. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** "3m" / "2h" / "4d" / "Nov 3" relative to `now` (UTC, locale-free so server and client agree). */
export function ago(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "–";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "seen 3m ago", but "seen just now" and "seen Nov 3": ago() already says "now" or a date for those. */
export function seen(iso: string, now: number): string {
  const a = ago(iso, now);
  return a === "now" ? "seen just now" : /^\d/.test(a) ? `seen ${a} ago` : `seen ${a}`;
}

// grouping by the owner's day (America/Indiana/Indianapolis), not UTC's; pure, so it lives with the tested helpers
export { dayLabel } from "@/lib/analytics/shape";

/** "2026-11-09 14:03 UTC". */
export const stamp = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** The domain of an email address when it looks like an employer's (not a free mail provider), for a logo. */
export function workDomain(email: string | null | undefined): string | null {
  const d = email?.split("@")[1]?.toLowerCase();
  if (!d || /^(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|me|proton|protonmail|aol|gmx|yandex|qq|163)\./.test(d) || d.endsWith(".example")) return null;
  return d;
}

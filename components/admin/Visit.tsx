"use client";
import { useRef, useState } from "react";
import ReplayPlayer, { type ReplayHandle } from "@/components/visitor-log/ReplayPlayer";
import { grid, TONE, type Tip } from "@/lib/pixel";
import { describeEvent, duration, offset, type EventRow, type VisitRow } from "@/lib/track/views";
import Px, { usePhone } from "./Px";
import { Empty, Mini, Sq, stamp } from "./ui";
import VisitStory from "./VisitStory";

const LANES = ["Read", "Open", "Ask", "Email", "Error"], TONES = [TONE.mid, TONE.high, TONE.white, TONE.lime, TONE.orange];
const LANE: Record<string, number> = { pageview: 0, section: 0, scroll: 0, read: 0, hover: 0, agent_open: 2, agent_turn: 2, composer_open: 3, composer_send: 3, identify: 3, error: 4 };
const lane = (e: EventRow) => LANE[e.type] ?? 1;
const SKIP = new Set(["active", "perf"]); // bookkeeping, not something they did
const host = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };

/** One visit: a five-lane timeline of what they did, the event list and the replay. Picking a square or an event jumps
 *  the replay there (loading it first), and a playing replay moves the timeline's playhead. */
export default function Visit({ v, events, seqs, open, replay }: { v: VisitRow; events: EventRow[]; seqs: number[]; open: boolean; replay?: unknown[] }) {
  const player = useRef<ReplayHandle>(null);
  const [now, setNow] = useState<number | null>(null); // the replay's clock, epoch ms
  const cols = usePhone() ? 24 : 60;
  const t0 = Date.parse(v.started_at);
  const shown = events.filter((e) => !SKIP.has(e.type));
  const reach = Math.max(1000, ...shown.map((e) => Date.parse(e.at) - t0)); // ends at the last event, so an idle tail does not squash it
  const active = events.reduce((s, e) => s + (e.type === "active" ? Number(e.data?.ms) || 0 : 0), 0);
  const slot = (at: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(((at - t0) / reach) * n)));

  const at = new Map<number, EventRow[]>(); // lane square -> what happened in it
  for (const e of shown) { const k = lane(e) * cols + slot(Date.parse(e.at), cols); at.set(k, [...(at.get(k) ?? []), e]); }
  const tips: Record<number, Tip> = {};
  for (const [k, es] of at) tips[k] = [offset(v.started_at, es[0].at), `${describeEvent(es[0]).slice(0, 80)}${es.length > 1 ? ` and ${es.length - 1} more` : ""}`];
  const head = now === null ? -1 : slot(now, cols);
  const cells = grid(cols, LANES.length, (c, r) => (at.has(r * cols + c) ? TONES[r] : c === head ? TONE.low : TONE.empty));
  // the closed row shows the visit as one line: the most telling thing in each slice
  const line = Array<number>(30).fill(-1);
  for (const e of shown) { const k = slot(Date.parse(e.at), 30); line[k] = Math.max(line[k], lane(e)); }
  const on = now === null ? -1 : shown.findLastIndex((e) => Date.parse(e.at) <= now);
  const canPlay = seqs.length > 0 || !!replay;
  const jump = (ms: number) => { setNow(ms); if (canPlay) player.current?.jump(ms); };

  return (
    <details className="card visit" open={open}>
      <summary>
        <span className="two"><b className="num">{stamp(v.started_at)}</b><span>{duration(Date.parse(v.ended_at) - t0)}, {duration(active)} active</span></span>
        <Mini cols={30} cells={line.map((l) => (l < 0 ? TONE.empty : TONES[l])).join("")} label={`${shown.length} events`} />
        <span className="mut sm cut">{[v.design, host(v.referrer), v.viewport].filter(Boolean).join(" · ")}</span>
      </summary>
      <div className="stack">
        {shown.length > 0 && (
          <div className="lanes">
            <div aria-hidden="true">{LANES.map((l) => <span key={l}>{l}</span>)}</div>
            <Px cols={cols} rows={LANES.length} cells={cells} tips={tips} instant={now !== null} label={`${shown.length} events over ${duration(reach)}`} onPick={(c) => jump(t0 + ((c + 0.5) / cols) * reach)} />
          </div>
        )}
        <VisitStory visitId={v.id} story={v.story ?? null} />
        <div className={canPlay ? "replay" : undefined}>
          {canPlay && <ReplayPlayer ref={player} visitId={v.id} seqs={seqs} events={replay} onTime={setNow} />}
          {shown.length ? (
            <ol className="events">
              {shown.map((e, i) => (
                <li key={e.id}><button type="button" className={i === on ? "on" : undefined} onClick={() => jump(Date.parse(e.at))}>
                  <time dateTime={e.at}>{offset(v.started_at, e.at)}</time><Sq t={TONES[lane(e)]} /><span>{describeEvent(e)}</span>
                </button></li>
              ))}
            </ol>
          ) : <Empty>No events in this visit.</Empty>}
        </div>
        <p className="dim sm">From {v.referrer || "direct"}{v.utm ? ` · ${Object.values(v.utm).join(" / ")}` : ""} · landed on {v.entry_url ?? "/"} · IP {v.ip ?? "–"} · {v.tz ?? "–"} · {v.lang ?? "–"}</p>
      </div>
    </details>
  );
}

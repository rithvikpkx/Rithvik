/** Chats: the list (each conversation as a strip of squares, grouped by day, keyboard-navigable) and one conversation
 *  (its turns timed in squares, the agent-window replica, and the owner's flag + notes). */
import type { Filters, MessageRow, SessionRow } from "@/lib/agent/chats";
import { placeLabel } from "@/lib/agent/chats";
import type { SessionSummary } from "@/lib/agent/chats-query";
import { estimateCost } from "@/lib/agent/pricing";
import type { Strip } from "@/lib/analytics/strips";
import { grid, TONE } from "@/lib/pixel";
import { fmtInt, fmtMs, fmtUsd } from "@/lib/status/format";
import { duration } from "@/lib/track/views";
import { deleteChat } from "@/app/admin/chats-actions";
import ChatReplica from "./ChatReplica";
import { KeyNav, Live } from "./live";
import { Face, Month, Pager } from "./People";
import Px from "./Px";
import Trash from "./Trash";
import { ago, Card, dayLabel, Empty, Ico, Mini, Sq, stamp } from "./ui";

type S = SessionRow & { is_owner?: boolean; visitor_id?: string | null };
const host = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };
const MARK = { u: TONE.white, t: TONE.low, a: TONE.high, e: TONE.orange };

/** A conversation as 30 squares in order: question, tools, answer, with a gap before each question. */
function ChatStrip({ s, turns }: { s: Strip | undefined; turns: number }) {
  const cells = (s?.marks ?? []).map((m, i) => (m.k === "u" && i ? TONE.empty : "") + (m.c ? TONE.faint : MARK[m.k])).join("").slice(0, 30);
  return <Mini cols={30} cells={cells.padEnd(30, TONE.empty)} label={`${turns} question${turns === 1 ? "" : "s"} over ${duration(s?.ms ?? 0)}`} />;
}

/** /admin/chats: every conversation, newest first, grouped by the owner's day; GET filters; j/k + Enter; an
 *  older/newest pager when the list is capped (`pager`, built by the page from the filters). */
export function ChatsView({ rows, f, base, now, strips, pager }: {
  rows: SessionSummary[]; f: Filters; base: string; now: number; strips: Record<string, Strip>; pager?: { newer: string | null; older: string | null };
}) {
  const groups: [string, SessionSummary[]][] = [];
  const days = Array<number>(30).fill(0), today = Math.floor(now / 86_400_000);
  for (const s of rows) {
    const day = dayLabel(s.created_at, now);
    if (groups.at(-1)?.[0] === day) groups.at(-1)![1].push(s); else groups.push([day, [s]]);
    const i = 29 - (today - Math.floor(Date.parse(s.created_at) / 86_400_000));
    if (i >= 0 && i < 30) days[i] += 1;
  }
  return (
    <>
      <header className="head">
        <div><h1>Chats</h1><Live at={now}>{rows.length} shown</Live></div>
        <Month days={days} now={now} label="Conversations shown, last 30 days" />
      </header>
      <form className="find" action={`${base}/chats`} role="search">
        <label className="field grow"><Ico name="find" /><input type="search" name="q" defaultValue={f.q} placeholder="Search what was said" aria-label="Search what was said" /></label>
        <label className="btn check"><input type="checkbox" name="email" value="1" defaultChecked={f.email} />Left an email</label>
        <label className="btn check"><input type="checkbox" name="follow" value="1" defaultChecked={f.followUp} />Flagged</label>
        {/* parseFilters reads these and listSessions applies them as UTC days, so the labels say so */}
        <label className="field date">From<input type="date" name="from" defaultValue={f.from ?? ""} aria-label="From (UTC day)" /></label>
        <label className="field date">To<input type="date" name="to" defaultValue={f.to ?? ""} aria-label="To (UTC day)" /></label>
        <button type="submit" className="btn pri">Search</button>
      </form>
      <Card aside={<span className="legend"><span><Sq t={TONE.white} />Question</span><span><Sq t={TONE.low} />Tool</span><span><Sq t={TONE.high} />Answer</span><span><Sq t={TONE.faint} />Cached</span><span><Sq t={TONE.orange} />Failed</span></span>}>
        {rows.length ? (
          <KeyNav>
            {groups.map(([day, list]) => (
              <section key={day} aria-label={day}>
                <h2 className="day">{day}</h2>
                <ul className="list">
                  {list.map((s0) => {
                    const s = s0 as SessionSummary & S, st = strips[s.id];
                    const who = [s.visitor_name, s.visitor_company, s.visitor_email && !s.visitor_name ? s.visitor_email : null].filter(Boolean).join(" · ");
                    return (
                      <li key={s.id}>
                        <a className="line chat" data-row href={`${base}/chats/${s.id}`}>
                          <Face id={s.visitor_id ?? s.id} email={s.visitor_email} />
                          <span className="two"><b className="cut">{s.preview || "(no question)"}</b>
                            <span className="cut">{s.follow_up && <span className="bad">Flagged · </span>}{s.is_owner && "You · "}{who || [s.city, s.country, host(s.referrer)].filter(Boolean).join(" · ") || "Anonymous"}</span></span>
                          <ChatStrip s={st} turns={s.turns} />
                          <span className="two"><b className="num">{s.turns} question{s.turns === 1 ? "" : "s"}</b><span className="num cut">{st ? `${fmtInt(st.tokens)} tokens` : "–"}</span></span>
                          <span className="dim num">{ago(s.created_at, now)}</span>
                        </a>
                        <Trash id={s.id} action={deleteChat} what="conversation" />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </KeyNav>
        ) : <Empty>No conversations match. Every conversation with the agent lands here (yours too, marked “You”, and left out of the analytics).</Empty>}
      </Card>
      <Pager newer={pager?.newer ?? null} older={pager?.older ?? null}>{f.to ? `Through ${f.to} (UTC)` : "Newest first"}</Pager>
    </>
  );
}

type Turn = { q: string; tools: string[]; a: MessageRow | null };

/** Groups a transcript into turns: a question, the tools it triggered, and its answer. */
function turnsOf(messages: MessageRow[]): Turn[] {
  const out: Turn[] = [];
  for (const m of messages) {
    if (m.role === "user") out.push({ q: m.content, tools: [], a: null });
    else if (m.role === "tool") {
      const t = (m.tools && typeof m.tools === "object" ? m.tools : {}) as { name?: unknown };
      (out.at(-1) ?? (out.push({ q: "", tools: [], a: null }), out.at(-1)!)).tools.push(typeof t.name === "string" ? t.name : m.content || "tool");
    } else if (out.at(-1) && !out.at(-1)!.a) out.at(-1)!.a = m;
    else out.push({ q: "", tools: [], a: m });
  }
  return out;
}

/** /admin/chats/<id>: who asked, the turns as a waterfall, the conversation in the agent's own window, flag + notes. */
export function ChatView({ s: s0, messages, base, visitorId, actions }: {
  s: SessionRow; messages: MessageRow[]; base: string; visitorId: string | null;
  actions?: { setFollowUp: (fd: FormData) => Promise<void>; saveNotes: (fd: FormData) => Promise<void> };
}) {
  const s = { ...s0, visitor_id: visitorId } as S;
  const turns = turnsOf(messages);
  const answers = messages.filter((m) => m.role === "assistant");
  const tokens = answers.reduce((x, m) => x + (m.tokens_in ?? 0) + (m.tokens_out ?? 0), 0);
  const cost = answers.reduce((x, m) => x + estimateCost(m.model ?? "", (m.tokens_in ?? 0) + (m.tokens_out ?? 0)), 0);
  const ttfb = answers.map((m) => m.ttfb_ms).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  const max = Math.max(1, ...answers.map((m) => m.total_ms ?? m.ttfb_ms ?? 0));
  const span = Date.parse(s.last_at) - Date.parse(s.created_at);
  const first = turns.find((t) => t.q)?.q;
  const facts: [string, string | null][] = [
    ["Name", s.visitor_name], ["Email", s.visitor_email], ["Company", s.visitor_company], ["Place", placeLabel(s) === "—" ? null : placeLabel(s)],
    ["Came from", s.referrer], ["First look", s.first_design], ["Started", stamp(s.created_at)], ["Device", s.user_agent],
    ["Share link", s.share_token ? `/c/${s.share_token}` : null],
  ];
  const unit = Math.max(100, Math.ceil(max / 60 / 50) * 50); // ms per square, so the slowest turn fits in 60
  return (
    <>
      <a className="back" href={`${base}/chats`}>← Chats</a>
      <header className="who">
        <Face id={s.visitor_id ?? s.id} email={s.visitor_email} size={11} />
        <div>
          <h1>{first ?? "Conversation"}</h1>
          <p className="mut">{[s.visitor_name || s.visitor_email || "Anonymous", placeLabel(s) !== "—" && placeLabel(s), host(s.referrer) && `via ${host(s.referrer)}`, stamp(s.created_at)].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="row end">
          {actions && (
            <form action={actions.setFollowUp}>
              <input type="hidden" name="id" value={s.id} />
              <input type="hidden" name="on" value={s.follow_up ? "0" : "1"} />
              <button className={`btn${s.follow_up ? " bad" : ""}`} type="submit" aria-pressed={s.follow_up}><Ico name="flag" />{s.follow_up ? "Flagged" : "Flag"}</button>
            </form>
          )}
          {visitorId && <a className="btn" href={`${base}/visitors/${visitorId}`}><Ico name="people" />Visitor</a>}
          {s.visitor_email && <a className="btn" href={`mailto:${s.visitor_email}`}><Ico name="mail" />Email</a>}
        </div>
      </header>

      <div className="grid">
        <Card icon="pulse" title="Timing" aside={<span className="legend end"><span><Sq t={TONE.low} />Waiting</span><span><Sq t={TONE.high} />Answering</span><span className="dim">1 square = {unit / 1000} s</span></span>}>
          <div className="stats">
            <div><b className="mid">{turns.length}</b><span>Turns</span></div>
            <div><b className="mid">{duration(Math.max(0, span))}</b><span>Long</span></div>
            <div><b className="mid">{fmtMs(ttfb.length ? ttfb[Math.floor(ttfb.length / 2)] : null)}</b><span>First word</span></div>
            <div><b className="mid">{fmtInt(tokens)}</b><span>Tokens · {fmtUsd(cost)}</span></div>
          </div>
          {turns.length ? (
            <ol className="trace">
              {turns.map((t, i) => {
                const a = t.a, wait = a?.ttfb_ms ?? 0, done = a?.total_ms ?? wait, bad = !!a && (!!a.error || (a.status ?? 0) >= 400);
                const cells = grid(60, 1, (c) => { const at = c * unit; return !a || at >= Math.max(done, unit) ? TONE.empty : at < wait ? TONE.low : bad ? TONE.orange : TONE.high; });
                return (
                  <li key={i}>
                    <span className="two"><b className="cut" title={t.q}>{t.q || "(no question)"}</b>{t.tools.length > 0 && <span className="cut mono">{t.tools.join(", ")}</span>}</span>
                    <Px cols={60} rows={1} cells={cells} label={a ? `First word ${fmtMs(a.ttfb_ms)}, done ${fmtMs(a.total_ms)}${a.cached ? ", from cache" : ""}${bad ? ", failed" : ""}` : "No answer"} />
                    <span className="two num"><b className={bad ? "bad" : undefined}>{a ? (bad ? `Failed ${a.status ?? ""}` : fmtMs(a.total_ms)) : "–"}</b><span>{a ? (a.cached ? "cached" : `${fmtInt((a.tokens_in ?? 0) + (a.tokens_out ?? 0))} tok`) : ""}</span></span>
                  </li>
                );
              })}
            </ol>
          ) : <Empty>No messages in this conversation.</Empty>}
        </Card>

        <div className="s8"><ChatReplica messages={messages} model={answers.find((m) => m.model)?.model ?? undefined} footer={`${turns.length} turns · read-only replica`} /></div>
        <aside className="s4 stack">
          <Card title="Notes">
            {actions ? (
              <form action={actions.saveNotes} className="stack">
                <input type="hidden" name="id" value={s.id} />
                <textarea className="field" name="notes" defaultValue={s.notes ?? ""} maxLength={5000} placeholder="Only you see these" aria-label="Private notes" />
                <button className="btn pri" type="submit">Save</button>
              </form>
            ) : <Empty>Notes appear here when signed in.</Empty>}
          </Card>
          <Card><dl className="kv">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Card>
        </aside>
      </div>
    </>
  );
}

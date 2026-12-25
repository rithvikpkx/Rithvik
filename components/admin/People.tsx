/** Visitors: the list (pixel face or company logo, 30-day activity squares, key events; keyboard-navigable) and the
 *  inspector (who they are, where, what RAG remembers, each visit as a timeline with its replay, their conversations). */
import type { MessageRow } from "@/lib/agent/chats";
import { int } from "@/lib/analytics/chart";
import { countryName } from "@/lib/analytics/geo";
import type { VisitorQuery } from "@/lib/analytics/server";
import type { Activity } from "@/lib/analytics/strips";
import { columns, TONE, type Tip } from "@/lib/pixel";
import type { MemoryRow } from "@/lib/track/memory";
import type { ChatLink, EventRow, VisitorRow, VisitRow } from "@/lib/track/views";
import { place, whoLabel } from "@/lib/track/views";
import { deleteVisitor } from "@/app/admin/chats-actions";
import ChatReplica from "./ChatReplica";
import { KeyNav, Live, Logo } from "./live";
import PixelMap from "./PixelMap";
import Px from "./Px";
import Trash from "./Trash";
import { ago, Card, Empty, Ico, Mini, seen, Sigil, stamp, workDomain } from "./ui";
import Visit from "./Visit";
import VisitorMemory from "./VisitorMemory";

const TYPES: [string, string][] = [["", "All"], ["business", "Business"], ["edu", "University"], ["isp", "Home"], ["hosting", "Hosting"], ["bot", "Bots"]];
const host = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };

/** Their employer's logo when their email names it, else their pixel face. */
export function Face({ id, email, size = 6 }: { id: string; email: string | null; size?: number }) {
  const face = <Sigil id={id} size={size} known={!!email} />, d = workDomain(email);
  return d ? <span className="face" style={{ width: size * 5 + 4, height: size * 5 + 4 }}><Logo host={d} size={size * 3} fallback={face} /></span> : face;
}

/** The last 30 days as squares, brighter for more visits that day (today on the right). */
const DayCells = ({ days }: { days: number[] }) => <Mini cols={30} label={`${days.reduce((a, b) => a + b, 0)} visits in the last 30 days`} cells={days.map((v) => (v > 1 ? TONE.white : v ? TONE.high : TONE.empty)).join("")} />;

/** Key events as small icons with counts. */
function KeyEvents({ k }: { k: Record<string, number> }) {
  const on = ([["ask", "questions to the agent", k.agent_turn], ["mail", "emails sent", k.composer_send], ["resume", "resume opens", k.resume], ["read", "case studies opened", k.overlay], ["id", "identified", k.identify]] as [string, string, number | undefined][]).filter(([, , n]) => n);
  return <span className="keys">{on.length ? on.map(([icon, label, n]) => <span key={icon} title={`${n} ${label}`}><Ico name={icon} label={label} />{n}</span>) : "Browsed"}</span>;
}

/** Counts per day for the last 30 days, as the small chart in a list's header. */
export function Month({ days, now, label }: { days: number[]; now: number; label: string }) {
  const tips = days.map((n, i): Tip => [int(n), new Date(now - (days.length - 1 - i) * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })]);
  return <div className="month"><Px {...columns({ now: days, rows: 5, width: 30, tips })} label={label} /><p className="dim sm">{label}</p></div>;
}

/** /admin/visitors: everyone tracked (bots hidden), most recently seen first, paginated; GET filters; j/k + Enter. */
export function VisitorsView({ rows, total, f, base, now, pageSize, activity }: {
  rows: VisitorRow[]; total: number; f: VisitorQuery; base: string; now: number; pageSize: number; activity: Record<string, Activity>;
}) {
  const qs = (o: Partial<VisitorQuery>) => {
    const m = { ...f, page: 0, ...o };
    return `${base}/visitors?${new URLSearchParams({ ...(m.q && { q: m.q }), ...(m.country && { country: m.country }), ...(m.type && { type: m.type }), ...(m.identified && { identified: "1" }), ...(m.page && { page: String(m.page) }) })}`;
  };
  const days = Array<number>(30).fill(0);
  for (const a of Object.values(activity)) a.days.forEach((n, i) => { days[i] += n; });
  return (
    <>
      <header className="head">
        <div><h1>Visitors</h1><Live at={now}>{int(total)} people</Live></div>
        <Month days={days} now={now} label="Visits by the people on this page, 30 days" />
      </header>
      <div className="find">
        <form action={`${base}/visitors`} role="search">
          <label className="field grow"><Ico name="find" /><input type="search" name="q" defaultValue={f.q} placeholder="Name, email, company, network, city" aria-label="Search visitors" /></label>
          <label className="field cc"><input name="country" defaultValue={f.country} placeholder="US" maxLength={2} aria-label="Country code" /></label>
          {f.type && <input type="hidden" name="type" value={f.type} />}
          {f.identified && <input type="hidden" name="identified" value="1" />}
          <button type="submit" className="btn">Search</button>
        </form>
        <nav className="seg" aria-label="Network">{TYPES.map(([v, l]) => <a key={v} href={qs({ type: v })} aria-current={f.type === v ? "true" : undefined}>{l}</a>)}</nav>
        <a className="btn" href={qs({ identified: !f.identified })} aria-current={f.identified ? "true" : undefined}><Ico name="id" />Identified</a>
      </div>
      <Card>
        {rows.length ? (
          <KeyNav>
            <ul className="list">
              {rows.map((v) => {
                const a = activity[v.id], who = whoLabel(v), co = v.company_given || v.company;
                const sub = [v.city, v.country, v.device, co !== who ? co : null, v.email !== who ? v.email : null, v.visitor_kind].filter(Boolean).join(" · ");
                return (
                  <li key={v.id}>
                    <a className="line visitor" data-row href={`${base}/visitors/${v.id}`}>
                      <Face id={v.id} email={v.email} />
                      <span className="two"><b className="cut">{who === "anonymous" ? <span className="mut">Anonymous</span> : who}{v.is_bot && <span className="chip">bot</span>}</b><span className="cut">{sub || "–"}</span></span>
                      <DayCells days={a?.days ?? Array(30).fill(0)} />
                      <KeyEvents k={a?.keys ?? {}} />
                      <span className="two"><b className="num">{v.visits} visit{v.visits === 1 ? "" : "s"}</b><span className="cut">{host(v.first_referrer) ?? "direct"}</span></span>
                      <span className="dim num">{ago(v.last_seen, now)}</span>
                    </a>
                    <Trash id={v.id} action={deleteVisitor} what="visitor, their visits, replays and chats" />
                  </li>
                );
              })}
            </ul>
          </KeyNav>
        ) : <Empty>No visitors match. Every browser that opens the site appears here, bots aside. Try clearing the filters.</Empty>}
      </Card>
      <Pager newer={f.page > 0 ? qs({ page: f.page - 1 }) : null} older={(f.page + 1) * pageSize < total ? qs({ page: f.page + 1 }) : null}>Page {f.page + 1} of {Math.max(1, Math.ceil(total / pageSize))}</Pager>
    </>
  );
}

/** The foot of a list: older / newer links around where you are, and the keys that move through it. */
export function Pager({ newer, older, children }: { newer: string | null; older: string | null; children: React.ReactNode }) {
  return (
    <div className="pager">
      <span className="hint"><kbd>j</kbd><kbd>k</kbd>move<kbd>Enter</kbd>open<kbd>/</kbd>search</span>
      <span className="row end">{newer && <a className="btn" href={newer}>← Newer</a>}<span className="mut sm">{children}</span>{older && <a className="btn" href={older}>Older →</a>}</span>
    </div>
  );
}

/** /admin/visitors/<id>: who they are, where, every visit as a timeline, their conversations as agent-window replicas. */
export function VisitorInspector({ v, visits, chats, messages, base, now, replay, memory }: {
  v: VisitorRow; visits: (VisitRow & { events: EventRow[]; replaySeqs: number[] })[]; chats: ChatLink[]; messages: Map<string, MessageRow[]>;
  base: string; now: number; replay?: unknown[];
  /** Conversation memory; the panel shows only when given (the lab fixtures leave it out). */
  memory?: MemoryRow | null;
}) {
  const who = whoLabel(v), co = v.company_given || v.company, where = place(v) === "—" ? null : place(v);
  const facts: [string, string | null | undefined][][] = [
    [["Name", v.name], ["Email", v.email], ["Company, as told", v.company_given], ["Role", v.role], ["They are", v.visitor_kind], ["Job posting", v.job_posting], ["Identified", v.identified_at ? stamp(v.identified_at) : null]],
    [["Company on the network", v.company], ["Network owner", v.org], ["Type", v.ip_type], ["ASN", v.asn]],
    [["Device", v.device], ["Browser", v.browser], ["System", v.os], ["Screen", v.screen], ["Languages", v.languages]],
    [["Place", where], ["Country", v.country ? countryName(v.country) : null], ["Time zone", v.timezone], ["First came from", v.first_referrer], ["Campaign", v.first_utm ? Object.entries(v.first_utm).map(([k, x]) => `${k.replace("utm_", "")}=${x}`).join(" ") : null]],
  ];
  const raw: [string, string][] = [["First seen", stamp(v.first_seen)], ["Last seen", stamp(v.last_seen)], ["IPs", v.ips.join(", ")], ["User agent", v.user_agent ?? "–"], ["Visitor id", v.id]];
  const located = typeof v.lat === "number" && typeof v.lng === "number" ? { lat: v.lat, lng: v.lng, value: 1, label: where ?? "Here", today: true } : null;
  return (
    <>
      <a className="back" href={`${base}/visitors`}>← Visitors</a>
      <header className="who">
        <Face id={v.id} email={v.email} size={11} />
        <div>
          <h1>{who === "anonymous" ? "Anonymous" : who}{v.is_bot && <span className="chip" title="Flagged automatically: automation flag, a crawler or headless browser signature, or no user agent">bot</span>}</h1>
          <p className="mut">{[co !== who ? co : null, where, `${v.visits} visit${v.visits === 1 ? "" : "s"}`, seen(v.last_seen, now)].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="row end">
          {chats[0] && <a className="btn" href={`${base}/chats/${chats[0].id}`}><Ico name="ask" />Latest chat</a>}
          {v.email && <a className="btn" href={`mailto:${v.email}`}><Ico name="mail" />Email</a>}
        </div>
      </header>

      <div className="grid">
        <Card icon="people" title="Profile">
          <div className="facts">{facts.map((f, i) => f.some(([, x]) => x) && <dl key={i} className="kv">{f.filter(([, x]) => x).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>)}</div>
          <details><summary>Raw</summary><dl className="kv wide">{raw.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl></details>
        </Card>
        {located && (
          <Card icon="globe" title="Where" span={memory !== undefined ? 8 : 12}>
            <PixelMap places={[located]} label={`${located.label} on a world map`} />
            <p className="row sm mut wrap"><a className="u" href={`https://www.openstreetmap.org/?mlat=${located.lat}&mlon=${located.lng}#map=11/${located.lat}/${located.lng}`} target="_blank" rel="noopener noreferrer">{located.lat.toFixed(3)}, {located.lng.toFixed(3)} ↗</a><span className="end">From the IP address, so city level at best</span></p>
          </Card>
        )}
        {memory !== undefined && <Card icon="id" title="Memory" span={located ? 4 : 12}><VisitorMemory id={v.id} memory={memory} off={v.memory_off} /></Card>}
      </div>

      <section className="stack" aria-labelledby="vs-h">
        <h2 id="vs-h" className="sec">Visits</h2>
        {visits.length ? visits.map((x, i) => <Visit key={x.id} v={x} events={x.events} seqs={x.replaySeqs} open={i === 0} replay={i === 0 ? replay : undefined} />) : <Empty>No visits recorded.</Empty>}
      </section>

      {chats.length > 0 && (
        <section className="stack" aria-labelledby="c-h">
          <h2 id="c-h" className="sec">Chats</h2>
          <div className="replicas">
            {chats.map((c) => (
              <div key={c.id} className="stack">
                <ChatReplica messages={messages.get(c.id) ?? []} short footer={`${stamp(c.created_at)} · ${c.visit_turns} question${c.visit_turns === 1 ? "" : "s"}`} />
                <a className="back" href={`${base}/chats/${c.id}`}>Open conversation →</a>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

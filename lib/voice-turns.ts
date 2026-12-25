/** Groups GPT-Live's transcript deltas into rows and logged turns. Voice mode is full duplex and the deltas carry no item
 *  id and no end-of-turn event, so the visitor's and the agent's words interleave whenever they talk over each other.
 *  Each speaker keeps one open row; a delta appends to its speaker's row whatever the other is doing, and a row only ends
 *  when its speaker has gone quiet for GAP_MS and the other speaker has started a turn of their own (or on flush).
 *  Pure: no React, no DOM, the clock is passed in, so it tests under plain node. */

export type Who = "user" | "agent";
/** What the caller should do to its transcript: open a row, replace an open row's text, close a row, or log a turn. */
export type TurnOp =
  | { t: "open"; who: Who; text: string }
  | { t: "text"; who: Who; text: string }
  | { t: "close"; who: Who }
  | { t: "commit"; q: string; a: string };

/** An open row. `seq` orders rows across speakers; `sent` is how much of a user row is already in a logged question. */
type Row = { seq: number; text: string; last: number; sent: number };
export type LiveTurns = {
  open: Partial<Record<Who, Row>>;
  /** When each speaker last spoke (ms), open row or not. */
  spoke: Record<Who, number>;
  /** Closed visitor rows not logged yet, with their order. */
  heard: { seq: number; text: string }[];
  seq: number;
};

/** Quiet time (ms) after which a speaker's row may end; shorter than a pause between turns, longer than one between words. */
export const GAP_MS = 800;

/** A fresh grouping state, for each voice session (or after a flush). */
export function liveTurns(): LiveTurns {
  return { open: {}, spoke: { user: -Infinity, agent: -Infinity }, heard: [], seq: 0 };
}

const other = (w: Who): Who => (w === "user" ? "agent" : "user");
/** Joins logged fragments: each trimmed, empties dropped. */
const join = (parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(" ");

/** Closes `who`'s open row; closing the agent's row logs a turn whose question is every visitor row that began before
 *  this answer did (an open one up to what has been said so far). Later rows, like a barge-in, wait for the next answer. */
function close(s: LiveTurns, who: Who): TurnOp[] {
  const row = s.open[who];
  if (!row) return [];
  delete s.open[who];
  if (who === "user") {
    s.heard.push({ seq: row.seq, text: row.text.slice(row.sent) });
    return [{ t: "close", who }];
  }
  const parts = s.heard.filter((h) => h.seq < row.seq).map((h) => h.text);
  s.heard = s.heard.filter((h) => h.seq > row.seq);
  const u = s.open.user;
  if (u && u.seq < row.seq) { parts.push(u.text.slice(u.sent)); u.sent = u.text.length; } // the rest of it goes with the next turn
  return [{ t: "close", who }, { t: "commit", q: join(parts), a: row.text.trim() }];
}

/** Takes one transcript delta from `who` at time `now` (ms) and returns the transcript changes it causes. */
export function feedDelta(s: LiveTurns, who: Who, delta: string, now: number): TurnOp[] {
  const own = s.open[who], oth = other(who);
  // a new turn: no open row, or this speaker paused and the other one has spoken since
  const fresh = !own || (now - own.last >= GAP_MS && s.spoke[oth] > own.last);
  if (!fresh) {
    own.text += delta; // deltas carry their own spacing
    own.last = s.spoke[who] = now;
    return [{ t: "text", who, text: own.text }];
  }
  if (!delta.trim()) return []; // a bare space can't start a row
  const ops = close(s, who);
  const o = s.open[oth];
  if (o && now - o.last >= GAP_MS) ops.push(...close(s, oth)); // still talking means talking over: that row stays open
  const text = delta.replace(/^\s+/, "");
  s.open[who] = { seq: ++s.seq, text, last: now, sent: 0 };
  s.spoke[who] = now;
  ops.push({ t: "open", who, text });
  return ops;
}

/** Ends everything (voice mode stopped): closes both rows, logs the answer with its question, and logs any visitor
 *  speech left over as a question with no answer. Safe to call twice. */
export function flushTurns(s: LiveTurns): TurnOp[] {
  const ops = [...close(s, "user"), ...close(s, "agent")];
  const q = join(s.heard.map((h) => h.text));
  if (q) ops.push({ t: "commit", q, a: "" });
  Object.assign(s, liveTurns());
  return ops;
}

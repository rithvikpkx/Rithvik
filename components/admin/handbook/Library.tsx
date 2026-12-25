"use client";
/** The handbook's list: every document as a strip of squares, a search through all the text, and where you stopped. */
import { useState } from "react";
import { squares, type Doc, type Kind } from "@/lib/handbook";
import { TONE, grid } from "@/lib/pixel";
import { KeyNav } from "../live";
import { Card, Empty, Ico, Mini, Sq } from "../ui";
import { Line } from "./Blocks";
import { useReading } from "./store";
import "./handbook.css";

/** Greys for what each part is; orange only for what went wrong. */
export const KIND_TONE: Record<Kind, string> = { lead: TONE.white, body: TONE.mid, why: TONE.high, wrong: TONE.orange, limits: TONE.low, questions: TONE.white, files: TONE.faint };
/** A document as squares, one per 20 words, down each column. */
function Strip({ doc }: { doc: Doc }) {
  const all = squares(doc, 20).map((n, i) => KIND_TONE[doc.sections[i].kind].repeat(n)).join(""), cols = Math.ceil(all.length / 3);
  return cols ? <Mini size={6} cols={cols} cells={grid(cols, 3, (c, r) => all[c * 3 + r] ?? ".")} /> : null;
}

type Hit = { doc: Doc; sec: string; title: string; before: string; match: string; after: string };
/** Sections that mention `q`, with the words around it. */
function find(docs: Doc[], q: string): Hit[] {
  return docs.flatMap((doc) => doc.sections.flatMap((s) => {
    const t = `${s.title} ${s.text}`, at = t.toLowerCase().indexOf(q);
    if (at < 0) return [];
    const from = Math.max(0, at - 70);
    return [{ doc, sec: s.id, title: s.title, before: (from ? "…" : "") + t.slice(from, at), match: t.slice(at, at + q.length), after: `${t.slice(at + q.length, at + q.length + 120)}…` }];
  }));
}

export default function Library({ docs, base }: { docs: Doc[]; base: string }) {
  const [typed, setTyped] = useState("");
  const { last, at, read } = useReading();
  const q = typed.trim().toLowerCase(), hits = q.length > 1 ? find(docs, q) : null;
  const links = { base, names: Object.fromEntries(docs.map((d) => [d.id, d.short])) };
  const open = docs.find((d) => d.id === last && !read.includes(d.id)), done = docs.filter((d) => read.includes(d.id)).length;
  if (!docs.length) return <Card><Empty>No documents yet. Write one here, or ask Claude to write one.</Empty></Card>;
  return (
    <>
      {open && <section className="card hb-start"><div className="two"><b>You were reading {open.short}</b><span>{done} of {docs.length} read so far.</span></div><a className="btn pri" href={`${base}/handbook/${open.id}${at ? `#${at}` : ""}`}>Continue</a></section>}
      <label className="field"><Ico name="find" /><input type="search" placeholder="Search every document" aria-label="Search every document" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      <KeyNav className="card hb-list">
        {hits ? (hits.length ? (
          <ul className="list">{hits.slice(0, 40).map((h) => (
            <li key={`${h.doc.id}#${h.sec}`}><a className="line hit" data-row href={`${base}/handbook/${h.doc.id}#${h.sec}`}><b>{h.doc.short}{h.title && <span className="dim"> · <Line links={links}>{h.title}</Line></span>}</b><span>{h.before}<mark>{h.match}</mark>{h.after}</span></a></li>
          ))}</ul>
        ) : <Empty>Nothing in the handbook mentions “{typed.trim()}”.</Empty>) : (
          <ul className="list">{docs.map((d, i) => (
            <li key={d.id}><a className="line doc" data-row href={`${base}/handbook/${d.id}`}>
              <span className="n">{i + 1}</span><span className="two"><b>{d.title}</b><span>{d.covers}</span></span><span className="strip"><Strip doc={d} /></span>
              <span className="st">{read.includes(d.id) ? <><Sq t={TONE.lime} />Read</> : `${d.minutes} min`}</span>
            </a></li>
          ))}</ul>
        )}
      </KeyNav>
      <p className="legend"><span><Sq t={TONE.white} />30 seconds, questions</span><span><Sq t={TONE.mid} />How it works</span><span><Sq t={TONE.high} />Decisions</span><span><Sq t={TONE.orange} />What went wrong</span><span><Sq t={TONE.low} />Limits</span><span>One square is about 20 words</span></p>
    </>
  );
}

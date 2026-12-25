"use client";
/** One document: a clickable map of it in squares, the text, what's on this page, and the read-aloud player. */
import { useEffect, useRef, useState } from "react";
import { passages, plain, readDoc, slug, squares, type Doc, type HandbookRow, type Section } from "@/lib/handbook";
import { COLORS } from "@/lib/pixel";
import { Ico } from "../ui";
import { Body, Line, type Links } from "./Blocks";
import { KIND_TONE } from "./Library";
import Player from "./Player";
import { reading, saveReading } from "./store";
import "./handbook.css";

type Next = { id: string; short: string; minutes: number } | null;
const ROWS = 4, CELL = 12, SIZE = 10;

/** The document as squares, one per 8 words: a section per shade, the one on screen in lime. Pointer only; the list
 *  beside the text does the same for the keyboard. */
function Map({ doc, now }: { doc: Doc; now: string }) {
  const n = squares(doc, 8, ROWS), from = n.map((_, i) => n.slice(0, i).reduce((a, b) => a + b, 0)), cols = Math.ceil(n.reduce((a, b) => a + b, 0) / ROWS);
  if (!cols) return null;
  /** The section under a click, gaps included. */
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), k = Math.floor(((e.clientX - r.left) / r.width) * cols) * ROWS + Math.floor(((e.clientY - r.top) / r.height) * ROWS);
    document.getElementById(doc.sections[Math.max(0, from.findLastIndex((f) => f <= k))].id)?.scrollIntoView();
  };
  return (
    <svg className="hb-map" onClick={pick} style={{ maxWidth: cols * 18 /* a short document keeps small squares */ }} viewBox={`0 0 ${cols * CELL - 2} ${ROWS * CELL - 2}`} shapeRendering="crispEdges" aria-hidden="true">
      {doc.sections.map((s, i) => (
        <g key={s.id} className={s.id === now ? "now" : undefined} fill={COLORS[Number(KIND_TONE[s.kind])]}>
          <title>{plain(s.title)}</title>
          {Array.from({ length: n[i] }, (_, k) => { const at = from[i] + k; return <rect key={k} x={Math.floor(at / ROWS) * CELL} y={(at % ROWS) * CELL} width={SIZE} height={SIZE} />; })}
        </g>
      ))}
    </svg>
  );
}

/** Opens every answer in a section, or closes them all. */
function ShowAll() {
  const [open, setOpen] = useState(false);
  return <button type="button" className="btn" onClick={(e) => { e.currentTarget.closest("section")!.querySelectorAll("details").forEach((d) => { d.open = !open; }); setOpen(!open); }}>{open ? "Hide all answers" : "Show all answers"}</button>;
}

export default function Reader({ row, links, prev, next }: { row: HandbookRow; links: Links; prev: Next; next: Next }) {
  const [doc] = useState(() => readDoc(row)), [lines] = useState(() => passages(doc)); // the page keys this by version
  const [now, setNow] = useState(doc.sections[0]?.id ?? ""), [listening, setListening] = useState(false);
  const jump = useRef<HTMLElement>(null), art = useRef<HTMLElement>(null);
  const at = `${links.base}/handbook`;

  useEffect(() => { // which section is on screen; reaching the end marks the document read
    let raf = 0;
    const look = () => {
      raf = 0;
      const secs = [...art.current!.querySelectorAll<HTMLElement>("[data-sec]")], end = scrollY > 0 && innerHeight + scrollY > document.documentElement.scrollHeight - 160;
      const id = (end ? secs.at(-1) : secs.findLast((s) => s.getBoundingClientRect().top < innerHeight * 0.35) ?? secs[0])?.dataset.sec;
      if (!id) return;
      setNow(id);
      const r = reading();
      if (r.last !== doc.id || r.at !== id || (end && !r.read.includes(doc.id))) saveReading({ last: doc.id, at: id, ...(end && !r.read.includes(doc.id) ? { read: [...r.read, doc.id] } : {}) });
    };
    const on = () => { raf ||= requestAnimationFrame(look); };
    on();
    addEventListener("scroll", on, { passive: true });
    return () => { removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [doc]);
  useEffect(() => { const bar = jump.current, a = bar?.querySelector<HTMLElement>(".on"); if (bar && a) bar.scrollLeft = a.offsetLeft - 16; }, [now]);

  const subs = (s: Section) => (s.kind === "body" || s.kind === "wrong" ? s.items.flatMap((b) => (b.t === "h" ? [b.text] : [])) : []);
  const titled = doc.sections.filter((s) => s.title);
  return (
    <>
      <div className="row hb-acts">
        <a className="back" href={at}>← Handbook</a>
        <button type="button" className="btn end" aria-pressed={listening} onClick={() => setListening(!listening)}><Ico name="play" />{listening ? "Stop listening" : "Listen to this document"}</button>
        <a className="btn" href={`${at}/interview?doc=${doc.id}`}><Ico name="mic" />Start a mock interview</a>
        <a className="btn" href={`${at}/${doc.id}/edit`}>Edit</a>
      </div>
      <header className="hb-head">
        <h1>{doc.title}</h1>
        <p className="st">{doc.minutes} min · {doc.words.toLocaleString("en-US")} words</p>
        {doc.note.length > 0 && <p className="hb-note"><Line links={links}>{doc.note.join(" ")}</Line></p>}
        <Map doc={doc} now={now} />
      </header>
      <nav className="hb-jump" aria-label="On this page" ref={jump}>{titled.map((s) => <a key={s.id} href={`#${s.id}`} className={s.id === now ? "on" : undefined}><Line links={links}>{s.title}</Line></a>)}</nav>
      <div className="hb">
        <article className="hb-body" ref={art}>
          <Body doc={doc} links={links} aside={(s) => (s.kind === "questions" ? <ShowAll /> : null)} />
          <nav className="hb-next" aria-label="More documents">
            {prev && <a href={`${at}/${prev.id}`}><span>← Previous</span><b>{prev.short}</b></a>}
            {next && <a className="r" href={`${at}/${next.id}`}><span>Next · {next.minutes} min</span><b>{next.short}</b></a>}
          </nav>
        </article>
        <nav className="hb-toc" aria-label="On this page, in detail">
          <span>On this page</span>
          {titled.map((s) => [
            <a key={s.id} href={`#${s.id}`} className={s.id === now ? "on" : undefined} aria-current={s.id === now ? "true" : undefined}><i className="sq" /><span><Line links={links}>{s.title}</Line></span></a>,
            ...subs(s).map((t) => <a key={`${s.id}${t}`} className="sub" href={`#${s.id}--${slug(plain(t))}`}><Line links={links}>{t.replace(/ \((built|planned)\)$/, "")}</Line></a>),
          ])}
        </nav>
      </div>
      {listening && <Player doc={doc} lines={lines} close={() => setListening(false)} />}
    </>
  );
}

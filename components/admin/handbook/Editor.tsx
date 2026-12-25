"use client";
/** Writes a document: Markdown on the left, the finished page on the right (a switch on phones). The unsaved draft is kept
 *  in this browser until it is saved, so a reload or an expired sign-in loses nothing. */
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState, useTransition } from "react";
import { readDoc, type HandbookRow } from "@/lib/handbook";
import type { Version } from "@/lib/handbook-db";
import { Card, Empty, stamp } from "../ui";
import { Body, type Links } from "./Blocks";
import "./handbook.css";

type Draft = { title: string; covers: string; body: string };
type Save = (d: Draft & { id?: string }) => Promise<{ id?: string; error?: string }>;
const TEMPLATE = `## In 30 seconds

The answer in plain words, as you would say it.

## How it works

## Design decisions

| Decision | Instead of | Why |
|---|---|---|
|  |  |  |

## What went wrong

## Limits

## Likely questions

**A question someone will ask?** Your answer.
`;
/** This browser's unsaved draft, if there is one. */
function stored(key: string): Draft | null {
  try { const d = JSON.parse(localStorage.getItem(key) ?? "null") as Draft | null; return d && typeof d.body === "string" ? { title: String(d.title ?? ""), covers: String(d.covers ?? ""), body: d.body } : null; } catch { return null; }
}

export default function Editor({ doc, versions, links, save, remove }: { doc: HandbookRow | null; versions: Version[]; links: Links; save: Save; remove: (id: string) => Promise<{ error?: string }> }) {
  const router = useRouter(), key = `rithvik-handbook-draft-${doc?.id ?? "new"}`, home = `${links.base}/handbook`;
  const [d, setD] = useState<Draft>(doc ? { title: doc.title, covers: doc.covers, body: doc.body } : { title: "", covers: "", body: TEMPLATE });
  const [say, setSay] = useState(doc ? "Every save keeps the version before it" : "Or ask Claude to write one, and it appears here");
  const [view, setView] = useState("write"), [sure, setSure] = useState(false), [pending, start] = useTransition();
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a stored draft can only be read after hydration
  useEffect(() => { const s = stored(key); if (s) { setD(s); setSay("Unsaved draft restored"); } }, [key]);

  const edit = (p: Partial<Draft>) => {
    const next = { ...d, ...p };
    setD(next); setSay("Not saved yet; kept in this browser");
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private window: only a save keeps it */ }
  };
  const forget = () => { try { localStorage.removeItem(key); } catch { /* nothing kept */ } };
  const put = () => start(async () => {
    try {
      const r = await save({ ...d, id: doc?.id });
      if (!r.id) return setSay(r.error ?? "Could not save. Your draft is still here.");
      forget(); router.push(`${home}/${r.id}`);
    } catch { setSay("Could not save. Your draft is still here; try again, or sign in again."); }
  });
  const drop = () => start(async () => {
    if (!sure) return setSure(true);
    const r = await remove(doc!.id).catch(() => ({ error: "Could not delete it." }));
    if (r.error) return setSay(r.error);
    forget(); router.push(home);
  });
  const body = useDeferredValue(d.body), shown = useMemo(() => readDoc({ id: "preview", title: "", covers: "", body, pos: 0, updated_at: "" }), [body]);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); put(); }} onKeyDown={(e) => { if (e.key === "s" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); put(); } }}>
      <a className="back" href={doc ? `${home}/${doc.id}` : home}>← {doc ? doc.title.split(":")[0] : "Handbook"}</a>
      <header className="head">
        <div><h1>{doc ? "Edit document" : "New document"}</h1><p className="st" role="status">{say}</p></div>
        <div className="head-r">{doc && <button type="button" className="btn" disabled={pending} onClick={drop}>{sure ? "Yes, delete it" : "Delete"}</button>}<button type="submit" className="btn pri" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
      </header>
      <div className="hb-meta">
        <label><span>Title</span><input className="field" value={d.title} maxLength={160} required autoComplete="off" onChange={(e) => edit({ title: e.target.value })} /></label>
        <label><span>What it covers</span><input className="field" value={d.covers} maxLength={400} autoComplete="off" onChange={(e) => edit({ covers: e.target.value })} /></label>
      </div>
      <div className="seg hb-seg" role="group" aria-label="View">{["write", "preview"].map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v === "write" ? "Write" : "Preview"}</button>)}</div>
      <div className="hb-edit" data-view={view}>
        <label><span className="sr">Text, in Markdown</span><textarea className="field" value={d.body} maxLength={200_000} onChange={(e) => edit({ body: e.target.value })} /></label>
        <div className="hb-prev"><article className="hb-body">{shown.sections.length ? <Body doc={shown} links={links} /> : <Empty>The finished page appears here as you write.</Empty>}</article></div>
      </div>
      {versions.length > 0 && <Card title="Earlier versions"><ul className="list">{versions.map((v) => (
        <li key={v.id}><span className="two hb-ver"><b>{v.title}</b><span>Replaced {stamp(v.replaced_at)} · {v.body.length.toLocaleString("en-US")} characters</span></span><button type="button" className="btn" onClick={() => { edit({ title: v.title, covers: v.covers, body: v.body }); setSay("Loaded. Save to make it current."); scrollTo(0, 0); }}>Load this version</button></li>
      ))}</ul></Card>}
    </form>
  );
}

"use client";
/** The owner's ideas: add one in a line, tick it off, open it for its notes, edit, move or delete it. Saves go through
 *  server actions; a tick shows at once and falls back if the save fails. */
import { useOptimistic, useState, useTransition } from "react";
import { STATUSES, grouped, type Area, type Idea, type Status } from "@/lib/ideas";
import { TONE, grid } from "@/lib/pixel";
import { Line, Notes, type Links } from "../handbook/Blocks";
import { Empty, Ico, Mini, Sq } from "../ui";
import "../handbook/handbook.css";
import "./ideas.css";

type Result = Promise<{ error?: string }>;
export type IdeaActions = {
  add: (i: { title: string; area: string; notes?: string }) => Result;
  save: (id: number, p: { title?: string; area?: string; notes?: string; status?: string; top?: boolean }) => Result;
  remove: (id: number) => Result;
  undo: (id: number) => Result;
  area: (name: string, a: { name: string; note: string }) => Result;
};
type Run = (work: () => Result, after?: () => void) => void;
/** Grey for an idea, white while it is being built, lime once it is done. */
const TONES: Record<Status, string> = { idea: TONE.mid, building: TONE.white, done: TONE.lime };
const VIEWS = [["open", "Open"], ["done", "Done"], ["all", "All"]] as const;

/** Picks one of the groups, or types a new one. Submits as `area`; give it a `key` to start it over. */
function GroupPick({ areas, value }: { areas: Area[]; value: string }) {
  const [fresh, setFresh] = useState(!areas.length);
  return fresh ? <input className="field" name="area" placeholder="New group" aria-label="New group" defaultValue={areas.length ? "" : "Features"} required maxLength={60} autoFocus={areas.length > 0} autoComplete="off" />
    : <select className="field" name="area" aria-label="Group" defaultValue={value} onChange={(e) => { if (e.target.value === "") setFresh(true); }}>{areas.map((a) => <option key={a.name}>{a.name}</option>)}<option value="">New group…</option></select>;
}

/** An idea's text fields: its words, its group and its notes. */
function Form({ idea, areas, busy, save, close }: { idea: Idea; areas: Area[]; busy: boolean; save: (p: { title: string; area: string; notes: string }) => void; close: () => void }) {
  return (
    <form className="id-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save({ title: String(f.get("title")), area: String(f.get("area")), notes: String(f.get("notes")) }); }}
      onKeyDown={(e) => { if (e.key === "Escape") close(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.requestSubmit(); } }}>
      <label><span>Idea</span><input className="field" name="title" defaultValue={idea.title} required maxLength={300} autoFocus autoComplete="off" /></label>
      <label><span>Group</span><GroupPick areas={areas} value={idea.area} /></label>
      <label className="wide"><span>Notes, in Markdown</span><textarea className="field" name="notes" defaultValue={idea.notes} maxLength={20_000} /></label>
      <div className="row wide"><button type="submit" className="btn pri" disabled={busy}>Save</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
    </form>
  );
}

const inView = (e: HTMLElement | null) => e?.scrollIntoView({ block: "center" });
/** One idea: its square ticks it off, its line opens it. */
function Row({ idea, areas, links, busy, run, act, mark, gone, follow, moved }: { /** saved into another group: open and in view there */ follow: boolean; moved: (id: number) => void; idea: Idea; areas: Area[]; links: Links; busy: boolean; run: Run; act: IdeaActions; mark: (id: number, s: Status) => void; gone: (i: Idea) => void }) {
  const [editing, setEditing] = useState(false), done = idea.status === "done";
  return (
    <li ref={follow ? inView : undefined} id={`idea-${idea.id}`} className={`id-row ${idea.status}`}>
      <button type="button" className="id-tick" role="checkbox" aria-checked={done} aria-label={`Done: ${idea.title}`} onClick={() => mark(idea.id, done ? "idea" : "done")}><i /></button>
      <details open={follow || undefined}>
        <summary><span className="t"><Line links={links}>{idea.title}</Line></span>{idea.status === "building" && <span className="chip">Building</span>}{idea.notes && <Ico name="read" label="Has notes" />}<span className="n">{idea.id}</span></summary>
        {editing ? <Form idea={idea} areas={areas} busy={busy} close={() => setEditing(false)} save={(p) => run(() => act.save(idea.id, p), () => { setEditing(false); if (p.area !== idea.area) moved(idea.id); })} /> : (
          <div className="id-open">
            {idea.notes ? <Notes md={idea.notes} links={links} id={`idea-${idea.id}`} /> : <p className="dim sm">No notes yet.</p>}
            <div className="row wrap">
              <span className="seg" role="group" aria-label="Status">{STATUSES.map((s) => <button key={s.id} type="button" aria-pressed={idea.status === s.id} onClick={() => mark(idea.id, s.id)}>{s.name}</button>)}</span>
              <button type="button" className="btn" onClick={() => setEditing(true)}>Edit</button>
              <button type="button" className="btn" disabled={busy} onClick={() => run(() => act.save(idea.id, { top: true }))}>Move to top</button>
              <button type="button" className="btn" disabled={busy} onClick={() => run(() => act.remove(idea.id), () => gone(idea))}>Delete</button>
            </div>
          </div>
        )}
      </details>
    </li>
  );
}

/** A group's card: its name, a square per idea, its note, then the ideas. */
function Group({ area, all, links, busy, run, act, children }: { area: Area; all: Idea[]; links: Links; busy: boolean; run: Run; act: IdeaActions; children: React.ReactNode }) {
  const [editing, setEditing] = useState(false), cells = grouped([area], all)[0]?.ideas.map((i) => TONES[i.status]).join("") ?? "";
  return (
    <section className="card id-group" aria-label={area.name}>
      <header><h2>{area.name}</h2>{cells && <Mini size={8} cols={cells.length} cells={cells} />}<button type="button" className="more" onClick={() => setEditing(!editing)}>{editing ? "Cancel" : "Edit group"}</button></header>
      {editing ? (
        <form className="id-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => act.area(area.name, { name: String(f.get("name")), note: String(f.get("note")) }), () => setEditing(false)); }}>
          <label className="wide"><span>Group name</span><input className="field" name="name" defaultValue={area.name} required maxLength={60} autoFocus autoComplete="off" /></label>
          <label className="wide"><span>Note for the whole group</span><textarea className="field short" name="note" defaultValue={area.note} maxLength={4000} /></label>
          <div className="row wide"><button type="submit" className="btn pri" disabled={busy}>Save</button></div>
        </form>
      ) : area.note && <Notes md={area.note} links={links} id={`area-${area.pos}`} />}
      {children}
    </section>
  );
}

export default function Ideas({ areas, ideas, links, act }: { areas: Area[]; ideas: Idea[]; links: Links; act: IdeaActions }) {
  const [list, flip] = useOptimistic(ideas, (l, p: { id: number; status: Status }) => l.map((i) => (i.id === p.id ? { ...i, status: p.status } : i)));
  const [busy, start] = useTransition(), [say, setSay] = useState(""), [gone, setGone] = useState<Idea | null>(null), [moved, setMoved] = useState(0);
  const [view, setView] = useState<string>("open"), [typed, setTyped] = useState(""), [title, setTitle] = useState(""), [area, setArea] = useState(areas[0]?.name ?? "Features"), [added, setAdded] = useState(0);

  const run: Run = (work, after) => start(async () => {
    const r = await work().catch(() => ({ error: "Could not save. Check your connection, or sign in again." }));
    setSay(r.error ?? "");
    if (!r.error) after?.();
  });
  const mark = (id: number, status: Status) => start(async () => {
    flip({ id, status });
    const r = await act.save(id, { status }).catch(() => ({ error: "Could not save. Check your connection, or sign in again." }));
    setSay(r.error ?? "");
  });
  const q = typed.trim().toLowerCase();
  const keep = (i: Idea) => (q ? `${i.title} ${i.notes} ${i.area}`.toLowerCase().includes(q) : view === "all" || (view === "done") === (i.status === "done"));
  const groups = grouped(areas, list, keep, !!q || view === "done"), n = (s: Status) => list.filter((i) => i.status === s).length;
  const cols = Math.min(40, Math.max(1, list.length)), tones = grouped(areas, list).flatMap((g) => g.ideas).sort((a, b) => STATUSES.findIndex((s) => s.id === b.status) - STATUSES.findIndex((s) => s.id === a.status)).map((i) => TONES[i.status]).join("");
  return (
    <div className="ideas">
      <header className="head">
        <div><h1>Ideas</h1><p className="st"><Sq t={TONE.mid} />{n("idea")} idea{n("idea") === 1 ? "" : "s"}<Sq t={TONE.white} />{n("building")} building<Sq t={TONE.lime} />{n("done")} done</p></div>
        {list.length > 0 && <Mini size={10} cols={cols} cells={grid(cols, Math.ceil(tones.length / cols), (c, r) => tones[r * cols + c] ?? ".")} />}
      </header>
      <form className="id-add" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get("area")); if (title.trim()) run(() => act.add({ title, area: to }), () => { setArea(to); setAdded((n) => n + 1); setTitle(""); setTyped(""); setView((v) => (v === "done" ? "open" : v)); }); }}>
        <input className="field" placeholder="Add an idea" aria-label="New idea" value={title} maxLength={300} autoComplete="off" enterKeyHint="done" onChange={(e) => setTitle(e.target.value)} />
        <GroupPick key={`${added} ${areas.map((a) => a.name).join()}`} areas={areas} value={area} />
        <button type="submit" className="btn pri" disabled={busy || !title.trim()}>Add</button>
      </form>
      <div className="id-bar">
        <label className="field"><Ico name="find" /><input type="search" placeholder="Search ideas and notes" aria-label="Search ideas and notes" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        <span className="seg" role="group" aria-label="Show">{VIEWS.map(([id, name]) => <button key={id} type="button" aria-pressed={!q && view === id} onClick={() => { setView(id); setTyped(""); }}>{name}</button>)}</span>
      </div>
      <p className={say || gone ? "st" : "sr"} role="status">{say ? <span className="bad">{say}</span> : gone && <>Deleted “{gone.title}”.<button type="button" className="u" onClick={() => run(() => act.undo(gone.id), () => setGone(null))}>Undo</button></>}</p>
      {groups.length ? groups.map((g) => (
        <Group key={g.area.name} area={g.area} all={list} links={links} busy={busy} run={run} act={act}>
          {g.ideas.length > 0 && <ul>{g.ideas.map((i) => <Row key={i.id} idea={i} areas={areas} links={links} busy={busy} run={run} act={act} mark={mark} gone={setGone} follow={moved === i.id} moved={setMoved} />)}</ul>}
        </Group>
      )) : <section className="card"><Empty>{q ? `No idea mentions “${typed.trim()}”.` : view === "done" ? "Nothing is done yet." : "No ideas yet. Add one above."}</Empty></section>}
    </div>
  );
}

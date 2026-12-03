"use client";
import { Fragment } from "react";
import { forgetVisitorMemory } from "@/app/admin/visit-actions";
import type { MemoryRow } from "@/lib/track/memory";
import { stamp } from "./ui";

/** What RAG remembers about one visitor between visits (summary, topics, open loops), with the owner's Forget button.
 *  Forget runs the same erase as the visitor's own "forget me", after a confirm. */
export default function VisitorMemory({ id, memory, off }: { id: string; memory: MemoryRow | null; off?: boolean }) {
  if (!memory) {
    return <div className="d-story"><p style={{ color: "var(--dim)" }}>{off ? "Memory off: this visitor asked RAG to forget them." : "No conversation memory yet."}</p></div>;
  }
  const facts: [string, string][] = [
    ["topics", memory.topics.join(" · ") || "–"],
    ...(memory.open_loops.length ? [["open loops", memory.open_loops.join(" · ")] as [string, string]] : []),
    ["hiring", memory.hiring ? "yes" : "no"],
    ["conversations", String(memory.sessions ?? 1)],
    ["updated", stamp(memory.updated_at)],
    ["expires", stamp(memory.expires_at)],
  ];
  return (
    <div className="d-story">
      {memory.summary ? <p>{memory.summary}</p> : null}
      <div className="d-raw"><dl style={{ marginTop: 0 }}>{facts.map(([k, x]) => <Fragment key={k}><dt>{k}</dt><dd>{x}</dd></Fragment>)}</dl></div>
      <form action={forgetVisitorMemory} onSubmit={(e) => { if (!confirm("Forget this visitor? This deletes the memory and the name, email, company, role and job posting they gave, and turns memory off for their browser.")) e.preventDefault(); }}>
        <input type="hidden" name="id" value={id} />
        <button type="submit">Forget</button>
      </form>
    </div>
  );
}

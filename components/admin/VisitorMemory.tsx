"use client";
import { forgetVisitorMemory } from "@/app/admin/visit-actions";
import type { MemoryRow } from "@/lib/track/memory";
import { stamp } from "./ui";

/** What RAG remembers about one visitor between visits (summary, topics, open loops), with the owner's Forget button.
 *  Forget runs the same erase as the visitor's own "forget me", after a confirm. */
export default function VisitorMemory({ id, memory, off }: { id: string; memory: MemoryRow | null; off?: boolean }) {
  if (!memory) return <p className="dim">{off ? "Memory is off: this visitor asked RAG to forget them." : "No conversation memory yet."}</p>;
  const facts: [string, string][] = [
    ["Topics", memory.topics.join(", ") || "–"],
    ...(memory.open_loops.length ? [["Open loops", memory.open_loops.join(", ")] as [string, string]] : []),
    ["Hiring", memory.hiring ? "Yes" : "No"],
    ["Conversations", String(memory.sessions ?? 1)],
    ["Updated", stamp(memory.updated_at)],
    ["Expires", stamp(memory.expires_at)],
  ];
  return (
    <>
      {memory.summary && <p>{memory.summary}</p>}
      <dl className="kv">{facts.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>
      <form action={forgetVisitorMemory} onSubmit={(e) => { if (!confirm("Forget this visitor? This deletes the memory and the name, email, company, role and job posting they gave, and turns memory off for their browser.")) e.preventDefault(); }}>
        <input type="hidden" name="id" value={id} />
        <button type="submit" className="btn">Forget</button>
      </form>
    </>
  );
}

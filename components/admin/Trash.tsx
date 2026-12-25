"use client";
import { Ico } from "./ui";

/** A small × that permanently deletes one row through a server action, after a confirm. */
export default function Trash({ id, action, what }: { id: string; action: (fd: FormData) => Promise<void>; what: string }) {
  return (
    <form action={action} className="trash" onSubmit={(e) => { if (!confirm(`Delete this ${what} permanently? This cannot be undone.`)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="icon-btn" aria-label={`Delete ${what}`} title={`Delete ${what}`}><Ico name="x" /></button>
    </form>
  );
}

"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Wave } from "./Px";

/** The AUX model's plain-English read of the period, written as soon as the brief opens. It sees aggregate numbers only
 *  (cached per period server-side). `write` is a server action; without one (the lab) the sample shows. */
export default function AiSummary({ write, sample }: { write?: () => Promise<{ text?: string; error?: string }>; sample?: string }) {
  const [text, setText] = useState<string | null>(sample ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = () => start(async () => {
    setError(null);
    const r: { text?: string; error?: string } = await write!().catch(() => ({ error: "The brief could not be written. Try again in a moment." }));
    if (r.text) setText(r.text); else setError(r.error ?? "Nothing came back.");
  });
  const asked = useRef(false); // opening the brief is the request; once is enough
  useEffect(() => { if (write && !asked.current) { asked.current = true; run(); } });
  return (
    <section aria-live="polite" aria-busy={busy}>
      {busy && <Wave busy cols={40} />}
      {text && !busy && <p className="read">{text}</p>}
      {error && <><p className="bad">{error}</p><button type="button" className="btn" onClick={run} disabled={busy}>Try again</button></>}
      <p className="dim sm">Written from totals only, never names, emails or questions.</p>
    </section>
  );
}

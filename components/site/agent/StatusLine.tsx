"use client";
import { useEffect, useMemo, useState } from "react";
import Mark from "@/components/site/mark/Mark";
import { SPIN_INTERVAL, statusSegments, type StatusState, type Usage } from "@/lib/agent/status";
import { verbAt, verbOrder } from "@/lib/agent/verbs";
import { useLive } from "./live";
import { useCopilot } from "./copilot";

/** The panel's bottom line, styled like Claude Code's. Owns its own clock so the spinner never re-renders the transcript.
 *  While idle with a conversation memory it ends in a "memory on · forget" chip whose button runs `onForget`; in voice
 *  mode with co-pilot remarks on, a "co-pilot" dot says so. */
export default function StatusLine({ usage, busySince, cooldown, model, onForget }: {
  usage: Usage;
  busySince: number | null;
  cooldown: { until: number; status: 429 | 503 } | null;
  model?: string;
  onForget?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const phase = useLive().phase, copilot = useCopilot();
  const live = phase !== "off" && phase !== "error"; // the co-pilot only ever speaks up in voice mode
  const limited = cooldown !== null && cooldown.until > now;
  const ticking = busySince !== null || limited;
  useEffect(() => {
    if (!ticking) return;
    // Reduced motion: still tick (the elapsed time is information) but not at spinner speed.
    const slow = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setInterval(() => setNow(Date.now()), slow ? 1000 : SPIN_INTERVAL * 2);
    return () => clearInterval(t);
  }, [ticking]);
  // idle with a known reset: refresh the "resets in" countdown twice a minute
  useEffect(() => {
    if (ticking || !usage.reset) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [ticking, usage.reset]);

  // A fresh verb order per turn (busySince changes on every submit), flavoured by the current look.
  const order = useMemo(() => (busySince === null ? [] : verbOrder(document.documentElement.dataset.design)), [busySince]);

  let state: StatusState = { kind: "idle", usage, now };
  if (busySince !== null) state = { kind: "busy", elapsedMs: Math.max(0, now - busySince), verb: verbAt(order, now - busySince) };
  else if (limited) state = { kind: "limited", status: cooldown.status, retrySecs: (cooldown.until - now) / 1000 };

  const segs = statusSegments(state);
  // The model sits right after "ready", where Claude Code keeps it.
  if (state.kind === "idle" && model) segs.splice(1, 0, { text: model, cls: "s-model" });
  return (
    <div className="agent-status" role="status">
      {segs.map((s, i) => {
        const cls = [s.tone, s.cls].filter(Boolean).join(" ") || undefined;
        // Busy: the spinner is the ouroboros drawing itself on and swallowing its tail (CSS-driven, no re-render per frame).
        if (state.kind === "busy" && i === 0) return <span key={i} className={cls} aria-hidden="true"><Mark kind="tiny" draw className="spinning ag-ouro" label="" /></span>;
        return <span key={i} className={cls}>{s.text}</span>;
      })}
      {live && copilot && <span className="s-copilot" title="Co-pilot remarks on: RAG may offer help now and then (voice settings)"><i aria-hidden="true" />co-pilot</span>}
      {state.kind === "idle" && usage.memory && onForget && (
        <span className="s-memory">memory on · <button type="button" onClick={onForget} title="Erase what RAG remembers about this browser">forget</button></span>
      )}
    </div>
  );
}

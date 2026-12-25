"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useLive } from "./live";

const TIP = {
  resting: "Resting to save power. RAG is still listening and wakes when you speak. The first reply after a pause can take a moment longer.",
  waking: "RAG was resting and just woke up. This first reply can take a moment longer than usual.",
} as const;

/** The standby chip in the live voice stage: a small moon while GPT-Live is parked, "Waking up" for a moment after it
 *  resumes, nothing otherwise. Hover or focus (desktop) or a tap (touch) shows what it means; screen
 *  readers hear "Resting" / "Awake" once per change. */
export default function Standby() {
  const st = useLive().standby;
  const id = useId();
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = !!st && openFor === st; // a tip opened while resting closes by itself when the state moves on
  const box = useRef<HTMLSpanElement>(null);
  // the status line changes only on a transition (and an emptied one is silent), so each change is announced once
  const said = st === "resting" ? "Resting" : st === "waking" ? "Awake" : "";

  // a tapped-open tip closes on a press anywhere else
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpenFor(null); };
    document.addEventListener("pointerdown", off);
    return () => document.removeEventListener("pointerdown", off);
  }, [open]);

  // aria-live off here: the stage around it is a polite live region, and the chip and tip would otherwise be read on
  // every mount and hover; the status span below is the one thing that speaks
  return (
    <span className="vo-rest" ref={box} aria-live="off" data-state={st ?? "awake"}>
      <span className="sr-only" role="status">{said}</span>
      {st && (
        <>
          <button type="button" className="vo-rest-chip" aria-describedby={id}
            onClick={() => setOpenFor(open ? null : st)} onBlur={() => setOpenFor(null)}>
            <svg className="ic" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {st === "resting" ? <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /> : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2" /></>}
            </svg>
            {/* resting: the moon alone, since the phase label already says it; waking: the words, since it does not */}
            {st === "resting" ? <span className="sr-only">Resting</span> : "Waking up"}
          </button>
          {/* always in the DOM while shown, so hover only toggles visibility and no live region hears it */}
          <span className="vo-rest-tip" id={id} role="tooltip" data-open={open}>{TIP[st]}</span>
        </>
      )}
    </span>
  );
}

"use client";
import { useState } from "react";
import { useSite } from "@/components/site/SiteProvider";
import { startResumeWalk } from "@/components/site/agent/resumeWalk";
import { leafBlocks } from "@/components/site/overlays/resumeGlow";
import { parseResumeWalk, resumeLines, sectionOf } from "@/lib/agent/resume-walk";

/** Lab trigger for the resume walk: builds a sample walk over the live resume page (/resume.html: its header, then a
 *  few lines a quarter, half and three quarters of the way down) and runs it without a voice session, so its steps
 *  are captioned and held instead of spoken (the glow, Prev, Next, Pause and the bottom sheet can all be tried here).
 *  The real walk's lines come from the server (the synced text) and its steps from the voice backend. */
export default function ResumeLab() {
  const { openResume } = useSite();
  const [note, setNote] = useState("");
  const run = async () => {
    const html = await fetch("/resume.html").then((r) => (r.ok ? r.text() : ""), () => "");
    const page = new DOMParser().parseFromString(html, "text/html");
    const lines = resumeLines(leafBlocks(page.body).map((b) => b.textContent ?? "").join("\n"));
    const starts = [1, ...[0.25, 0.5, 0.75].map((f) => Math.max(1, Math.round(lines.length * f)))];
    const walk = parseResumeWalk({ lines, steps: starts.map((from, k) => ({ from, to: Math.min(lines.length, from + 2),
      say: k ? `Sample step ${k + 1}: a few lines under ${sectionOf(lines, from) || "the resume"}.` : "A sample walk. It starts at the top of the resume." })) });
    if (!walk) return setNote("no synced resume page here"); // an uploaded PDF is current, or nothing is synced
    setNote("");
    void startResumeWalk(walk, openResume);
  };
  return <button className="ui-btn" onClick={run}>Resume walk{note ? ` (${note})` : ""}</button>;
}

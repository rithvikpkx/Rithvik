"use client";
import { useEffect, useMemo, useRef } from "react";
import { alignLines, lineKey, neverGlow, sectionOf, type ResumeWalk } from "@/lib/agent/resume-walk";
import { Icon } from "../Glyph";
import { calm } from "../agent/cursor";
import { useLive } from "../agent/live";
import { dropWalk, useWalk } from "../agent/walk";
import WalkNav, { useWalkWindow } from "../agent/WalkNav";
import { leafBlocks, mountGlow, type Glow } from "./resumeGlow";
import "./code.css";
import "./resume-walk.css";

/** The resume window's walk bar (show_resume): while RAG walks the visitor through the resume, the part
 *  each step points at glows on the page and its sentence shows here (and is spoken in voice mode), with Prev / Next /
 *  Pause like the code window and an × to end the walk. Renders nothing without a walk. `doc` is the resume's own
 *  document once it has loaded (the framed /resume.html); with a PDF viewer instead there is nothing to glow, so the
 *  bar quotes the lines it points at (not while the resume is still loading, `busy`). The narration itself runs in
 *  ../agent/walk; closing the window ends it. */
export default function ResumeWalkBar({ doc, busy }: { doc: Document | null; busy: boolean }) {
  const snap = useWalk("resume"), walk = snap?.of as ResumeWalk | undefined, mode = snap?.mode ?? "idle";
  const voice = useLive().phase !== "off"; // the line is being spoken, so the caption isn't announced as well
  const i = walk ? Math.min(snap?.i ?? 0, walk.steps.length - 1) : 0, s = walk?.steps[i];

  useWalkWindow("resume", walk);

  // Which blocks of the page show each numbered line. A block that shows a phone number, a graduation date (the page's
  // own scrub only knows the "expected" kind) or the GPA is never pointed at.
  const blocks = useMemo(() => (doc?.body ? leafBlocks(doc.body) : []), [doc]);
  const hidden = useMemo(() => neverGlow(blocks.map((b) => b.textContent ?? "")), [blocks]);
  const at = useMemo(() => (walk ? alignLines(walk.lines.map(lineKey), blocks.map((b) => lineKey(b.textContent ?? ""))) : []), [walk, blocks]);
  const targets = useMemo(() => {
    const els = new Set<HTMLElement>(); // two lines of one paragraph share a block
    for (let n = s?.from ?? 1; n <= (s?.to ?? 0); n++) for (const k of at[n - 1] ?? []) if (!hidden[k]) els.add(blocks[k]);
    return [...els];
  }, [s, at, blocks, hidden]);

  // One ring per resume document: it slides from part to part, and goes with the walk or the document.
  const glow = useRef<Glow | null>(null);
  useEffect(() => () => { glow.current?.remove(); glow.current = null; }, [doc]);
  useEffect(() => {
    if (!doc || (!targets.length && !glow.current)) return;
    (glow.current ??= mountGlow(doc))?.point(targets, calm(), blocks.filter((_, k) => hidden[k]));
  }, [doc, targets, blocks, hidden]);
  useEffect(() => { glow.current?.pulse(mode === "playing" && !calm()); }, [doc, targets, mode]);

  if (!walk || !s) return null;
  const where = sectionOf(walk.lines, s.from);
  return (
    <footer className="code-cap rw-bar">
      <p className="code-say" aria-live={voice ? "off" : "polite"}>{s.say}</p>
      {/* nothing glows (a PDF viewer, or a line the page words differently): show the lines themselves instead */}
      {!targets.length && !busy && <p className="rw-quote">{walk.lines.slice(s.from - 1, s.to).join(" · ")}</p>}
      <div className="code-nav">
        <span className="code-at">Step {i + 1} of {walk.steps.length}{where ? ` · ${where}` : ""}{mode === "paused" ? " · paused" : ""}</span>
        <WalkNav kind="resume" i={i} n={walk.steps.length} mode={mode} />
        <button type="button" className="ui-ic" onClick={() => dropWalk("resume", walk)} aria-label="End the resume walk"><Icon name="x" /></button>
      </div>
    </footer>
  );
}

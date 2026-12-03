import { useEffect, useState } from "react";
import Link from "next/link";
import { version } from "@/package.json";

/** localStorage flag: this browser has seen the memory notice, so later conversations open without it. */
const NOTICE_KEY = "rithvik-memory-notice";

/** The ouroboros as a hand-built 11x11 pixel grid (X = lit, o = the eye): a ring that thickens toward the head and bites its tail. */
const GRID = [
  "...XXXX....",
  "..XX....XX.",
  ".XX.....XoX",
  "XX......XXX",
  "X........XX",
  "X........XX",
  "X........XX",
  "XX......XX.",
  ".XX....XX..",
  "..XX..XX...",
  "...XXXX....",
];
const PIXELS = GRID.flatMap((row, y) => [...row].flatMap((c, x) => (c === "X" ? [[x, y] as const] : [])));

/** True until this browser has seen the notice; false when storage is blocked (there is no way to show it only once,
 *  and the privacy page says it anyway). */
function noticeDue(): boolean {
  try { return !localStorage.getItem(NOTICE_KEY); } catch { return false; }
}

/** The chat's opening block, laid out like Claude Code's: logo, name and version, model, then a dim hint. A browser's
 *  first conversation also gets the one-time conversation-memory notice. */
export default function StartBlock({ model }: { model?: string }) {
  // Lazy init (not an effect): the dock only mounts client-side, so localStorage is there. Read on mount and marked
  // seen just after, so the next conversation (or a reload) opens without it.
  const [notice] = useState(noticeDue);
  useEffect(() => { if (notice) try { localStorage.setItem(NOTICE_KEY, "1"); } catch { /* blocked storage: nothing to mark */ } }, [notice]);
  return (
    <div className="agent-start">
      <svg className="as-logo" viewBox={`0 0 ${GRID[0].length} ${GRID.length}`} aria-hidden="true" shapeRendering="crispEdges">
        {PIXELS.map(([x, y], i) => <rect key={i} x={x} y={y} width="1" height="1" style={{ "--i": x + y } as React.CSSProperties} />)}
      </svg>
      <div className="as-text">
        <p className="as-name"><b>RAG</b> <span>v{version}</span></p>
        <p>{model ? `${model} · ` : ""}Rithvik Augmented Generation</p>
      </div>
      <p className="as-hint">/help for commands · ⌘K to toggle · esc to interrupt</p>
      {notice && (
        <p className="as-hint as-notice">
          RAG remembers a short summary of what you asked about on this browser for 90 days so it can pick up where you left off.
          Say &lsquo;forget me&rsquo; or type /forget anytime. <Link href="/privacy">Privacy</Link>
        </p>
      )}
    </div>
  );
}

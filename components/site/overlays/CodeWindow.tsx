"use client";
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { viewEnd, type CodeWalk } from "@/lib/agent/code";
import { highlight, type Tok } from "@/lib/code/highlight";
import Window from "../windows/Window";
import { useSite } from "../SiteProvider";
import { Icon } from "../Glyph";
import { endCodeWalk, toggleCodeWalk, useCodeWalk, walkTo } from "../agent/codeWalk";
import { useLive } from "../agent/live";
import "./code.css";

/** One line of code: its number in the sticky gutter, then its tokens as spans (text nodes only, never markup).
 *  Memoised, so a step change re-renders only the lines entering or leaving the glow. */
const Line = memo(function Line({ n, toks, on }: { n: number; toks: Tok[]; on: boolean }) {
  return (
    <div className="cl" data-on={on || undefined}>
      <span className="cl-n" aria-hidden="true">{n}</span>
      <code className="cl-t">{toks.map((t, i) => (t.t ? <span key={i} className={`tk-${t.t}`}>{t.s}</span> : t.s))}</code>
    </div>
  );
});

/** The code window: one file from Rithvik's GitHub as RAG walks through it. The active step's lines glow and scroll
 *  into view while its sentence shows in the caption strip (and is spoken in voice mode); Prev / Next step through the
 *  ranges, and "Open on GitHub" leads to the same lines there. The narration itself runs in ../agent/codeWalk; closing
 *  this window ends it. */
export default function CodeWindow({ walk }: { walk: CodeWalk }) {
  const { close: closeLayer, layers } = useSite();
  const snap = useCodeWalk();
  const { step, mode } = snap.walk === walk ? snap : { step: 0, mode: "idle" as const };
  const i = Math.min(step, walk.steps.length - 1), s = walk.steps[i], last = walk.steps.length - 1;
  const voice = useLive().phase !== "off"; // the line is being spoken, so the caption isn't announced as well
  const rows = useMemo(() => highlight(walk.lines, walk.lang), [walk]);
  const box = useRef<HTMLDivElement>(null);

  // Closing the window ends this walk's narration. Deferred a tick and cancelled by a remount, because React's dev
  // StrictMode unmounts and remounts once right after opening, which would otherwise end the walk as it starts.
  const ending = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(ending.current);
    return () => { ending.current = setTimeout(() => endCodeWalk(walk), 0); };
  }, [walk]);

  // Bring the active range into view: centred when it fits, else from its first line. The box is scrolled directly
  // (scrollIntoView would also move the page behind the window).
  useLayoutEffect(() => {
    const el = box.current, row = el?.querySelector<HTMLElement>(".cl");
    if (!el || !row) return;
    const lh = row.offsetHeight, top = (s.from - walk.start) * lh, h = (s.to - s.from + 1) * lh;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
    el.scrollTo({ top: Math.max(0, h >= el.clientHeight ? top - lh : top - (el.clientHeight - h) / 2), left: 0, behavior: calm ? "auto" : "smooth" });
  }, [walk, s]);

  const end = viewEnd(walk);
  return (
    <Window
      title={`${walk.repo}/${walk.path}`} icon="braces" label={`Code: ${walk.path}`} name="code" className="code-win" onClose={() => closeLayer("code")} opened={layers.code}
      actions={<a className="ui-btn" href={`${walk.href}#L${s.from}-L${s.to}`} target="_blank" rel="noopener noreferrer">Open on GitHub</a>}
    >
      <div className="code-body" ref={box} tabIndex={0} role="region" aria-label={`${walk.path}, lines ${walk.start} to ${end} of ${walk.total}`}>
        {/* --from / --count place the glow ring over the active range in CSS, from the fixed line height */}
        <div className="code-lines" data-mode={mode} style={{ "--from": s.from - walk.start, "--count": s.to - s.from + 1, "--digits": String(end).length } as React.CSSProperties}>
          {rows.map((toks, k) => { const n = walk.start + k; return <Line key={n} n={n} toks={toks} on={n >= s.from && n <= s.to} />; })}
          <span className="code-glow" aria-hidden="true" />
        </div>
      </div>
      <footer className="code-cap">
        <p className="code-say" aria-live={voice ? "off" : "polite"}>{s.say}</p>
        <div className="code-nav">
          <span className="code-at">Step {i + 1} of {walk.steps.length} · lines {s.from}-{s.to}{mode === "paused" ? " · paused" : ""}</span>
          {mode !== "idle" && (
            <button type="button" className="ui-ic" onClick={toggleCodeWalk} aria-label={mode === "paused" ? "Resume the walk" : "Pause the walk"}><Icon name={mode === "paused" ? "play" : "pause"} /></button>
          )}
          <button type="button" className="ui-btn" disabled={i === 0} onClick={() => walkTo(walk, -1)}>Prev</button>
          {/* during a narration Next on the last step ends it, so it stays enabled until then */}
          <button type="button" className="ui-btn" disabled={i === last && mode === "idle"} onClick={() => walkTo(walk, 1)}>Next</button>
        </div>
      </footer>
    </Window>
  );
}

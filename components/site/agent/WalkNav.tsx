"use client";
import { useEffect, useRef } from "react";
import { Icon } from "../Glyph";
import { dropWalk, walkBy, walkToggle, type WalkKind, type WalkSnap } from "./walk";

/** Pause / Prev / Next for a walk that runs in its own window (the code window, the resume). */
export default function WalkNav({ kind, i, n, mode }: { kind: WalkKind; i: number; n: number; mode: WalkSnap["mode"] }) {
  return (
    <>
      {mode !== "idle" && (
        <button type="button" className="ui-ic" onClick={() => walkToggle(kind)} aria-label={mode === "paused" ? "Resume the walk" : "Pause the walk"}><Icon name={mode === "paused" ? "play" : "pause"} /></button>
      )}
      <button type="button" className="ui-btn" disabled={i === 0} onClick={() => walkBy(kind, -1)}>Prev</button>
      {/* during a narration Next on the last step ends it, so it stays enabled until then */}
      <button type="button" className="ui-btn" disabled={i === n - 1 && mode === "idle"} onClick={() => walkBy(kind, 1)}>Next</button>
    </>
  );
}

/** Closing a walk's window ends the walk of `of`. Deferred a tick and cancelled by a remount, because React's dev
 *  StrictMode unmounts and remounts once right after opening, which would otherwise end the walk as it starts. */
export function useWalkWindow(kind: WalkKind, of: object | undefined) {
  const ending = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(ending.current);
    if (of) return () => { ending.current = setTimeout(() => dropWalk(kind, of), 0); };
  }, [kind, of]);
}

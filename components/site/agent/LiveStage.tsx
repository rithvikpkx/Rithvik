"use client";
import { useEffect, useRef } from "react";
import { liveAudio, livePhase, type Phase } from "./live";
import VoiceBars, { stillNow } from "./VoiceBars";
import "./voice.css";

const WORD: Record<Phase, string> = { off: "", connecting: "Connecting", switching: "One moment", ready: "Ready", listening: "Listening", thinking: "Thinking", speaking: "Speaking", resting: "Resting", error: "" };
const HOLD_MS = 600; // a gap between words shorter than this doesn't flip "Speaking" or "Listening"

/** Where the stage reads the session from: ./live in the site, a preview clip in /lab/voice. */
export type StageFeed = { phase: typeof livePhase; audio: typeof liveAudio };
const LIVE_FEED: StageFeed = { phase: livePhase, audio: liveAudio };

/** Voice mode's stage: the orb, the phase as a word, then bars that follow whoever is talking (RAG in the accent colour,
 *  the visitor in grey). The bars' frame loop is the only clock: it also sets data-live and --v (the loudness the orb and
 *  the glow swell with) on the nearest .live-host (the agent bar, or the mock interview), and the word, outside React, so nothing re-renders while a voice plays. */
export default function LiveStage({ feed = LIVE_FEED }: { feed?: StageFeed }) {
  const root = useRef<HTMLSpanElement>(null);
  const word = useRef<HTMLSpanElement>(null);
  const seen = useRef<{ shown: Phase | ""; talk: Phase | null; at: number; v: number }>({ shown: "", talk: null, at: 0, v: 0 });
  useEffect(() => {
    const bar = root.current?.closest<HTMLElement>(".live-host"), x = seen.current;
    return () => { bar?.removeAttribute("data-live"); bar?.style.removeProperty("--v"); x.shown = ""; };
  }, []);

  const read = () => {
    const x = seen.current, raw = feed.phase(), now = performance.now(), bar = root.current?.closest<HTMLElement>(".live-host");
    if (raw === "speaking" || raw === "listening") { x.talk = raw; x.at = now; }
    const held = (raw === "ready" || raw === "thinking") && x.talk && now - x.at < HOLD_MS;
    const ph = held ? x.talk! : raw;
    if (ph !== x.shown) {
      x.shown = ph;
      bar?.setAttribute("data-live", ph);
      if (word.current) word.current.textContent = WORD[ph];
    }
    const a = feed.audio(); // read every frame, so the output's delay line stays current
    const bands = ph === "speaking" ? a.rag : ph === "listening" ? a.you : null;
    x.v += ((stillNow() ? 0 : bands?.level ?? 0) - x.v) * 0.35; // smoothed, so the orb breathes instead of flickering
    bar?.style.setProperty("--v", x.v.toFixed(3));
    return { bands, wait: ph === "thinking" || ph === "connecting" || ph === "switching" };
  };

  return (
    <span className="ls" ref={root}>
      <span className="vo-orb" aria-hidden="true"><i /><i /><i /></span>
      <span className="ls-word" ref={word} />
      <VoiceBars read={read} />
    </span>
  );
}

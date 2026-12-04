"use client";
import { useEffect, useMemo, useState } from "react";
import LiveStage, { type StageFeed } from "@/components/site/agent/LiveStage";
import { BlobThumb } from "@/components/site/agent/VoiceBlob";
import { MATERIALS, blobOf } from "@/lib/voice-blob";
import { VOICES } from "@/lib/voice";
import type { Phase } from "@/components/site/agent/live";
import { previewVoice, speechAudio, stopSpeaking } from "@/components/site/agent/speech";
import { SILENT } from "@/lib/voice-audio";
import "@/components/site/agent/agent.css";

/** A conversation's phases in order, with how long each lasts (seconds), for the Auto mode. */
const SCRIPT: [Phase, number][] = [["connecting", 1.6], ["ready", 2.2], ["listening", 3.6], ["thinking", 2.2], ["speaking", 5], ["ready", 1.8], ["listening", 2.6], ["thinking", 1.4], ["speaking", 3.8], ["resting", 3.4]];
const TOTAL = SCRIPT.reduce((a, s) => a + s[1], 0);
/** Speech-like loudness: syllables at ~8 Hz under a slower phrase swell. */
const env = (t: number) => Math.max(0, (0.25 + 0.75 * Math.abs(Math.sin(t * 8.3)) * Math.abs(Math.sin(t * 2.1 + 1.3))) * (0.75 + 0.25 * Math.sin(t * 23)));

/** A simulated session: phase from the script (or pinned), levels shaped like speech, and audio bands to match. */
function simFeed(pinned: Phase | "auto"): StageFeed {
  const now = () => performance.now() / 1000;
  const phase = (): Phase => {
    if (pinned !== "auto") return pinned;
    let x = now() % TOTAL;
    for (const [p, d] of SCRIPT) { if (x < d) return p; x -= d; }
    return "ready";
  };
  const levels = () => { const t = now(), p = phase(); return { mic: p === "listening" ? env(t * 1.07 + 5) * 0.9 : 0, out: p === "speaking" ? env(t) : 0 }; };
  // fine bands shaped like speech: voicing and vowels follow the level, formants shimmer, sibilants come in short bursts
  const bands = (v: number) => {
    const t = performance.now() / 1000;
    const fine = Array.from({ length: 12 }, (_, i) => i < 5 ? v * (1 - i * 0.05) : i < 9 ? v * (0.55 + 0.45 * Math.sin(t * 7 + i * 1.7)) : v * Math.max(0, Math.sin(t * 3.1 + i)) ** 4);
    return { level: v, low: v, mid: v * 0.85, high: v * 0.5, fine };
  };
  return { phase, levels, audio: () => { const l = levels(); return { rag: bands(l.out), you: bands(l.mic) }; } };
}

/** Real audio without a live session: the picked voice's preview clip, played through speech.ts's analyser, drives the
 *  stage exactly as RAG's output would (speaking while it is audible). */
const clipFeed: StageFeed = {
  audio: () => ({ rag: speechAudio() ?? SILENT, you: SILENT }),
  levels: () => ({ mic: 0, out: speechAudio()?.level ?? 0 }),
  phase: () => ((speechAudio()?.level ?? 0) > 0.04 ? "speaking" : "ready"),
};

type Mode = Phase | "auto" | "clip";
const MODES: Mode[] = ["auto", "ready", "listening", "thinking", "speaking", "resting", "connecting", "clip"];

/** /lab/voice: the voice-mode stage and every voice's blob, driven by simulated audio (no mic, no session), or by
 *  "clip": the picked voice's real preview clip through the same analyser path as the settings card. */
export default function VoiceLab() {
  const [voice, setVoice] = useState("marin");
  const [mode, setMode] = useState<Mode>("auto");
  const feed = useMemo(() => (mode === "clip" ? clipFeed : simFeed(mode)), [mode]);
  /** Picks a mode; "clip" (a click, so sound may start) plays the picked voice's preview, anything else stops it. */
  const choose = (m: Mode) => { setMode(m); if (m === "clip") void previewVoice(voice); else stopSpeaking(); };
  useEffect(() => stopSpeaking, []); // leaving the page stops a clip still playing
  return (
    <main style={{ minHeight: "100vh", padding: 32, background: "#08090c", color: "#ececef", font: "14px/1.5 system-ui", display: "grid", gap: 28, alignContent: "start" }}>
      <div className="agent" style={{ position: "relative", inset: "auto", maxWidth: 760, transform: "none" }}>
        <div className="agent-bar">
          <span className="vo-stage"><LiveStage voice={voice} onTap={() => {}} feed={feed} /></span>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {MODES.map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => choose(m)}
            style={{ padding: "6px 12px", borderRadius: 999, border: "1px solid #333", background: mode === m ? "#ececef" : "transparent", color: mode === m ? "#08090c" : "#ececef", cursor: "pointer" }}>{m}</button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: 8, maxWidth: 900 }}>
        {VOICES.map((v) => (
          <button key={v.id} type="button" onClick={() => { setVoice(v.id); if (mode === "clip") void previewVoice(v.id); }}
            style={{ display: "grid", justifyItems: "center", gap: 6, padding: 10, borderRadius: 12, border: `1px solid ${voice === v.id ? "#ececef" : "#222"}`, background: "transparent", color: "inherit", cursor: "pointer", textTransform: "capitalize" }}>
            <BlobThumb voice={v.id} size={56} />{v.id}<span style={{ fontSize: 11, opacity: 0.6 }}>{MATERIALS[blobOf(v.id).mat]}</span>
          </button>
        ))}
      </div>
    </main>
  );
}

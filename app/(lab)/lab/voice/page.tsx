"use client";
import { useEffect, useMemo, useState } from "react";
import LiveStage, { type StageFeed } from "@/components/site/agent/LiveStage";
import type { Phase } from "@/components/site/agent/live";
import { previewVoice, speechAudio, stopSpeaking } from "@/components/site/agent/speech";
import { SILENT } from "@/lib/voice-audio";
import "@/components/site/agent/agent.css";

const PHASES: Phase[] = ["connecting", "ready", "thinking", "resting"];
type Mode = Phase | "rag" | "you";

/** /lab/voice: the voice-mode stage without a session: a phase held still, or a stored voice clip through the same
 *  analyser path as the settings card, as RAG or as the visitor. */
export default function VoiceLab() {
  const [mode, setMode] = useState<Mode>("ready");
  const feed = useMemo<StageFeed>(() => ({
    audio: () => { const b = speechAudio() ?? SILENT; return { rag: b, you: b }; },
    phase: () => (mode !== "rag" && mode !== "you" ? mode : (speechAudio()?.level ?? 0) < 0.04 ? "ready" : mode === "rag" ? "speaking" : "listening"),
  }), [mode]);
  /** Picks a mode; a clip plays inside the click, so sound may start. */
  const choose = (m: Mode) => { setMode(m); if (m === "rag" || m === "you") void previewVoice(m === "rag" ? "marin" : "cedar"); else stopSpeaking(); };
  useEffect(() => stopSpeaking, []); // leaving the page stops a clip still playing
  return (
    <main style={{ minHeight: "100vh", padding: 32, background: "#08090c", color: "#ececef", font: "14px/1.5 system-ui", display: "grid", gap: 28, alignContent: "start" }}>
      <div className="agent" style={{ position: "relative", inset: "auto", maxWidth: 720, margin: 0 }}>
        <div className="agent-bar live-host"><span className="vo-stage"><LiveStage feed={feed} /></span></div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {([...PHASES, "rag", "you"] as Mode[]).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => choose(m)}
            style={{ padding: "6px 12px", borderRadius: 999, border: "1px solid #333", background: mode === m ? "#ececef" : "transparent", color: mode === m ? "#08090c" : "#ececef", cursor: "pointer" }}>{m === "rag" ? "RAG talks" : m === "you" ? "You talk" : m}</button>
        ))}
      </div>
    </main>
  );
}

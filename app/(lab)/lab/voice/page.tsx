"use client";
import { useMemo, useState } from "react";
import LiveStage, { type StageFeed } from "@/components/site/agent/LiveStage";
import VoiceForm from "@/components/site/agent/VoiceForm";
import { VOICES } from "@/lib/voice";
import type { Phase } from "@/components/site/agent/live";
import "@/components/site/agent/agent.css";

/** A conversation's phases in order, with how long each lasts (seconds), for the Auto mode. */
const SCRIPT: [Phase, number][] = [["connecting", 1.6], ["ready", 2.2], ["listening", 3.6], ["thinking", 2.2], ["speaking", 5], ["ready", 1.8], ["listening", 2.6], ["thinking", 1.4], ["speaking", 3.8], ["resting", 3.4]];
const TOTAL = SCRIPT.reduce((a, s) => a + s[1], 0);
/** Speech-like loudness: syllables at ~8 Hz under a slower phrase swell. */
const env = (t: number) => Math.max(0, (0.25 + 0.75 * Math.abs(Math.sin(t * 8.3)) * Math.abs(Math.sin(t * 2.1 + 1.3))) * (0.75 + 0.25 * Math.sin(t * 23)));

/** A simulated session: phase from the script (or pinned), levels and 8-band spectra shaped like speech. */
function simFeed(pinned: Phase | "auto"): StageFeed {
  const mic = new Array(8).fill(0), out = new Array(8).fill(0);
  const now = () => performance.now() / 1000;
  const phase = (): Phase => {
    if (pinned !== "auto") return pinned;
    let x = now() % TOTAL;
    for (const [p, d] of SCRIPT) { if (x < d) return p; x -= d; }
    return "ready";
  };
  return {
    phase,
    levels: () => { const t = now(), p = phase(); return { mic: p === "listening" ? env(t * 1.07 + 5) * 0.9 : 0, out: p === "speaking" ? env(t) : 0 }; },
    spectrum: () => {
      const t = now(), p = phase();
      for (let i = 0; i < 8; i++) {
        out[i] = p === "speaking" ? env(t + i * 0.13) * (1 - i * 0.09) : 0;
        mic[i] = p === "listening" ? env(t * 1.07 + 5 + i * 0.11) * (0.9 - i * 0.08) : 0;
      }
      return { mic, out };
    },
  };
}

const MODES: (Phase | "auto")[] = ["auto", "ready", "listening", "thinking", "speaking", "resting", "connecting"];

/** /lab/voice: the voice-mode stage and every voiceform, driven by simulated audio (no mic, no session). */
export default function VoiceLab() {
  const [voice, setVoice] = useState("marin");
  const [mode, setMode] = useState<Phase | "auto">("auto");
  const feed = useMemo(() => simFeed(mode), [mode]);
  return (
    <main style={{ minHeight: "100vh", padding: 32, background: "#08090c", color: "#ececef", font: "14px/1.5 system-ui", display: "grid", gap: 28, alignContent: "start" }}>
      <div className="agent" style={{ position: "relative", inset: "auto", maxWidth: 760, transform: "none" }}>
        <div className="agent-bar">
          <span className="vo-stage"><LiveStage voice={voice} onTap={() => {}} feed={feed} /></span>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {MODES.map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
            style={{ padding: "6px 12px", borderRadius: 999, border: "1px solid #333", background: mode === m ? "#ececef" : "transparent", color: mode === m ? "#08090c" : "#ececef", cursor: "pointer" }}>{m}</button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: 8, maxWidth: 900 }}>
        {VOICES.map((v) => (
          <button key={v.id} type="button" onClick={() => setVoice(v.id)}
            style={{ display: "grid", justifyItems: "center", gap: 6, padding: 10, borderRadius: 12, border: `1px solid ${voice === v.id ? "#ececef" : "#222"}`, background: "transparent", color: "inherit", cursor: "pointer", textTransform: "capitalize" }}>
            <VoiceForm voice={v.id} size={44} />{v.id}
          </button>
        ))}
      </div>
    </main>
  );
}

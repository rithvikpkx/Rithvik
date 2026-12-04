"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../Glyph";
import { BASE_RATE, INVITE } from "@/lib/voice";
import { stopSpeaking, useSpeaker } from "./speech";
import VoiceForm from "./VoiceForm";
import { useLive } from "./live";
import { dismissVoiceInvite, markVoiceUsed, startVoiceMode, useVoiceFresh } from "./voiceHint";
import "./voice.css";

type Clip = "idle" | "loading" | "playing" | "failed";
let clipUrl: string | null = null; // the fetched clip as a blob URL, kept for the page's life so a replay is instant

/** The voice-mode invite card in the open dock: a small orb, the invite line as a caption, "Hear RAG" (plays the cached
 *  clip from /api/voice/invite, only on press), "Talk to RAG" (starts voice mode) and a close. Shown until the visitor
 *  dismisses it or voice mode connects once; hidden while voice mode is connecting or on. Always mounted (it renders
 *  nothing when hidden) so it notices voice mode being used from the bar's own button too. */
export default function VoiceInvite({ open }: { open: boolean }) {
  const lv = useLive();
  const fresh = useVoiceFresh();
  const pick = useSpeaker().voice; // voice mode starts in the visitor's pick, so the button wears its shape
  const [clip, setClip] = useState<Clip>("idle");
  const audio = useRef<HTMLAudioElement | null>(null);
  const gen = useRef(0); // bumps on every play/stop so a slow fetch can't start sound after a stop

  useEffect(() => { if (lv.phase === "ready") markVoiceUsed(); }, [lv.phase]);

  const show = open && fresh && (lv.phase === "off" || lv.phase === "error");

  /** Silences the clip and drops any pending load. */
  const stop = () => {
    gen.current++;
    audio.current?.pause();
    audio.current = null;
    setClip((c) => (c === "failed" ? c : "idle"));
  };
  const stopRef = useRef(stop);
  useEffect(() => { stopRef.current = stop; });
  // The card going away (dock closed, dismissed, voice mode starting, unmount) never leaves the clip playing.
  useEffect(() => { if (!show) stopRef.current(); }, [show]);
  useEffect(() => () => stopRef.current(), []);

  /** Plays the invite line, or stops it. Fetched as a blob on the first press (the browser and CDN cache the immutable
   *  URL); the element is made inside the press so playback keeps the gesture. */
  const toggleClip = async () => {
    if (clip === "loading" || clip === "playing") { stop(); return; }
    stopSpeaking(); // one voice at a time
    const mine = ++gen.current;
    const a = new Audio();
    audio.current = a;
    setClip("loading");
    try {
      if (!clipUrl) {
        const res = await fetch(`/api/voice/invite?v=${INVITE.v}`);
        if (!res.ok) throw new Error(String(res.status));
        clipUrl = URL.createObjectURL(await res.blob()); // a blob plays everywhere (no byte-range requests to the route)
      }
      if (mine !== gen.current) return;
      a.src = clipUrl;
      a.playbackRate = BASE_RATE; // the agent's "1x", so the clip sounds like the replies
      a.onended = () => { if (mine === gen.current) { audio.current = null; setClip("idle"); } };
      await a.play();
      if (mine === gen.current) setClip("playing");
    } catch {
      if (mine === gen.current) { audio.current = null; setClip("failed"); } // the clip is a bonus: voice mode still works
    }
  };

  /** Starts voice mode; dispatched synchronously so the mic prompt keeps this click's activation. */
  const talk = () => { stop(); startVoiceMode(); };

  /** Hides the invite for good, handing focus back to the prompt (the button that had it disappears). */
  const dismiss = () => { stop(); dismissVoiceInvite(); document.getElementById("agent-input")?.focus(); };

  if (!show) return null;
  const busy = clip === "loading" || clip === "playing";
  return (
    <div className="vo-invite" role="group" aria-label="Voice mode" data-clip={clip}>
      {/* the clip is spoken in the invite's own voice, so its shape is that voice's, blooming while it plays */}
      <VoiceForm voice={INVITE.voice} size={34} animate talking={clip === "playing"} className="vi-form" />
      <p className="vi-text">
        <span className="vi-k">Voice mode</span>
        <span className="vi-cap">{INVITE.text}</span>
      </p>
      <span className="vi-acts">
        {clip !== "failed" && (
          <button type="button" className="vi-btn vi-hear" aria-pressed={busy} onClick={() => void toggleClip()}
            aria-label={busy ? "Stop the clip" : "Hear RAG say hello"}>
            <Icon name={busy ? "square" : "play"} /><span>{busy ? "Stop" : "Hear RAG"}</span>
          </button>
        )}
        <button type="button" className="vi-btn vi-talk" onClick={talk} aria-label="Talk to RAG: start voice mode (uses your microphone)">
          <VoiceForm voice={pick} size={20} className="vo-seed" /><span>Talk to RAG</span>
        </button>
        <button type="button" className="vi-x" onClick={dismiss} aria-label="Hide the voice mode tip" title="Hide"><Icon name="x" /></button>
      </span>
    </div>
  );
}

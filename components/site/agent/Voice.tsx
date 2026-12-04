"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../Glyph";
import { setSpeaker, stopSpeaking, useSpeaker } from "./speech";
import { RESUME_KEY, keepLive, liveActive, startLive, stopLive, tuneLive, unmuteLive, useLive, type LiveHandlers } from "./live";
import { play } from "./sfx";
import { useVoice } from "./useVoice";
import { startPageFeed } from "./pageFeed";
import { tourRunning } from "./tour";
import { startCopilot, useCopilotHint } from "./copilot";
import { useSite } from "../SiteProvider";
import { pulseTool } from "./pulse";
import Standby from "./Standby";
import LiveStage from "./LiveStage";
import VoiceSettings from "./VoiceSettings";
import { BlobSwatch } from "./VoiceBlob";
import { escElsewhere } from "./keys";
import { VOICE_START } from "./voiceHint";
import "./voice.css";

/** Voice controls for the agent bar. One voice system: the visitor's voice, style and speed picks drive both modes.
 *  - voice mode: a live, full-duplex conversation (./live) that can use the site's tools, transcripts flowing into the
 *    log through `live`, with the picked voice's shape alive on the stage (./LiveStage);
 *  - the mic: hold-to-talk dictation into the prompt (tap on touch; hold Space in the empty prompt);
 *  - the speaker: read typed answers aloud, with a picker for voice, style and speed.
 *  `reveal`, passed only while the chat panel is closed, reopens it: in voice mode the stage takes the prompt's place,
 *  so the prompt's own click-to-open is gone and the stage (and its "Show chat" button) offers it instead. */
export default function Voice({ onTranscript, live, reveal }: { onTranscript: (text: string) => void; live: LiveHandlers; reveal?: () => void }) {
  const { state, message, meterRef, start, stop } = useVoice(onTranscript);
  const sp = useSpeaker();
  const hint = useCopilotHint(); // a co-pilot offer shown while the session rests
  const { content } = useSite();
  const lv = useLive();
  // a soft tick when voice mode is about to end by itself, so a visitor looking elsewhere notices the warning
  useEffect(() => { if (lv.warning) play("tick"); }, [lv.warning]);
  const on = lv.phase !== "off" && lv.phase !== "error";
  const [open, setOpen] = useState(false);
  const pop = useRef<HTMLSpanElement>(null);
  const stage = useRef<HTMLSpanElement>(null);
  const liveBtn = useRef<HTMLButtonElement>(null);
  const handlers = useRef(live);
  useEffect(() => { handlers.current = live; });
  const busy = state === "listening" || state === "transcribing";
  const keys = useRef({ busy, speaking: sp.speaking, on });
  const heldKey = useRef(false);
  useEffect(() => { keys.current = { busy, speaking: sp.speaking, on }; });

  // The stage hides the prompt: focus left in it would swallow keys (T for the next look) into a field nobody sees.
  useEffect(() => {
    if (!on) return;
    const bar = stage.current?.closest<HTMLElement>(".agent-bar");
    if (document.activeElement?.classList.contains("ab-input") && bar?.contains(document.activeElement)) liveBtn.current?.focus({ preventScroll: true });
  }, [on]);

  // While voice mode is on, the page feed keeps the session told what the visitor is looking at.
  useEffect(() => (on ? startPageFeed(() => handlers.current.context?.()) : undefined), [on]);
  // ...and the co-pilot may offer help, a few times at most (lib/agent/copilot has the rules)
  const site = useRef(content);
  useEffect(() => { site.current = content; });
  useEffect(() => (on ? startCopilot(() => site.current) : undefined), [on]);

  // Picks made during a session apply to it: style and speed at once, a new voice after a quick reconnect (./live).
  useEffect(() => { if (on) tuneLive({ voice: sp.voice, style: sp.style, rate: sp.rate }); }, [on, sp.voice, sp.style, sp.rate]);

  // Leaving the page or closing the dock ends a session (it is billed by the minute).
  useEffect(() => () => stopLive(), []);

  // The picker closes on an outside press.
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!pop.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", off);
    return () => document.removeEventListener("pointerdown", off);
  }, [open]);

  /** Starts voice mode with the conversation so far, so it continues rather than starting over. */
  const begin = () => {
    stopSpeaking(); stop(true);
    void startLive(
      { transcript: (w, d) => handlers.current.transcript(w, d), turnEnd: () => handlers.current.turnEnd(), tool: (n, a) => handlers.current.tool(n, a).then((r) => pulseTool(n, r)),
        history: () => handlers.current.history?.() ?? "", refreshUsage: () => handlers.current.refreshUsage?.(),
        context: () => handlers.current.context?.() ?? {}, ended: (m) => { play("stop"); handlers.current.ended?.(m); } }, // read per call: a voice swap needs the latest
      { voice: sp.voice, style: sp.style, rate: sp.rate },
    ).then(() => {
      if (liveActive()) play("start"); // connected (a failed or cancelled start stays silent)
      handlers.current.refreshUsage?.();
    });
  };
  /** Starts or ends voice mode (this click is the gesture the mic and audio need). */
  const toggleLive = () => {
    if (on) { stopLive(); play("stop"); return; } // stopLive closes the transcript rows too
    begin();
  };
  // Voice mode was on when the page changed (e.g. into recruiter mode): pick the conversation back up.
  const beginRef = useRef(begin);
  useEffect(() => { beginRef.current = begin; });
  useEffect(() => {
    let resume = false;
    try { resume = sessionStorage.getItem(RESUME_KEY) === "1"; sessionStorage.removeItem(RESUME_KEY); } catch { /* no carry-over */ }
    if (resume) beginRef.current();
  }, []);
  // The dock's voice invite starts voice mode too: its click dispatches this synchronously, so the gesture carries over.
  useEffect(() => { const go = () => beginRef.current(); window.addEventListener(VOICE_START, go); return () => window.removeEventListener(VOICE_START, go); }, []);

  // Space-hold in the empty prompt; Esc ends voice mode / silences speech / cancels recording before the dock's own Esc.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // (not while a window, the Artboard or a dialog has focus: those own their Esc)
      // (and not during a tour: its first Esc pauses it, the next stops it, and voice mode stays on)
      if (e.key === "Escape" && !tourRunning() && (keys.current.busy || keys.current.speaking || keys.current.on) && !escElsewhere(e, pop.current?.closest(".agent") ?? null)) {
        e.stopPropagation(); stopSpeaking(); stop(true); setOpen(false);
        if (keys.current.on) { stopLive(); play("stop"); } // the same falling pair as the button
        return;
      }
      if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey || keys.current.on) return;
      if (heldKey.current) { e.preventDefault(); return; } // swallow auto-repeat
      const t = e.target;
      if (t instanceof HTMLTextAreaElement && t.id === "agent-input" && t.value === "" && !e.repeat) {
        e.preventDefault(); heldKey.current = true; stopSpeaking(); void start();
      }
    };
    const release = () => { if (heldKey.current) { heldKey.current = false; stop(); } };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === " ") release(); };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", release);
    };
  }, [start, stop]);

  return (
    <>
      {on ? (
        // with the panel closed, a press anywhere on the stage that isn't one of its own buttons brings the chat back
        <span className="vo-stage" ref={stage} aria-live="polite" data-reveal={reveal ? "" : undefined}
          onClick={reveal && ((e) => { if (!(e.target as Element).closest("button")) reveal(); })}>
          <LiveStage voice={sp.voice} onTap={unmuteLive} />
          {lv.muted
            ? <button type="button" className="vo-unmute" onClick={unmuteLive}>Tap to hear RAG</button>
            : <>
              {/* words only where they matter: a warning before voice mode ends by itself wins over the co-pilot's offer */}
              {lv.warning === "idle" ? <span className="vo-phase vo-warn">Ending soon, it&apos;s quiet. <button type="button" className="vo-keep" onClick={keepLive}>Keep going</button></span>
                : lv.warning === "time" ? <span className="vo-phase vo-warn">About a minute left</span>
                : hint && <span className="vo-phase vo-hint">{hint}</span>}</>}
          <Standby />
          {reveal && <button type="button" className="vo-btn vo-reveal" aria-label="Show the conversation" title="Show chat"
            // this button goes once the chat opens: keep keyboard focus in the dock rather than dropping it to <body>
            onClick={() => { reveal(); liveBtn.current?.focus({ preventScroll: true }); }}><Icon name="chevron-down" /></button>}
        </span>
      ) : (
        <span className="vo-status" role="status" aria-live="polite" data-state={lv.message ? "error" : state}>{lv.message || message}</span>
      )}
      <span className="vo-cap">
      <button type="button" ref={liveBtn} className="vo-btn vo-live" aria-pressed={on} onClick={toggleLive} disabled={lv.phase === "connecting"}
        aria-label={on ? "End voice mode" : "Voice mode"} data-tip={on ? "End voice (Esc)" : "Talk with RAG"}>
        {on ? <Icon name="x" /> : <BlobSwatch voice={sp.voice} size={20} className="vo-seed" />}
      </button>
      {!on && (
        <button type="button" className="vo-btn vo-mic" data-state={state} ref={(el) => { meterRef.current = el; }}
          aria-label={state === "listening" ? "Stop recording" : "Hold to talk"} data-tip="Hold to dictate"
          disabled={state === "transcribing"}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            stopSpeaking();
            if (e.pointerType === "touch") { if (state === "listening") stop(); else void start(); return; } // tap-to-toggle: holding a finger fights scrolling
            e.currentTarget.setPointerCapture(e.pointerId);
            void start();
          }}
          onPointerUp={(e) => { if (e.pointerType !== "touch") stop(); }}
          onPointerCancel={(e) => { if (e.pointerType !== "touch") stop(true); }}
          onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); stopSpeaking(); void start(); } }}
          onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); stop(); } }}>
          <svg className="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="13" rx="3" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><path d="M12 19v3" />
          </svg>
        </button>
      )}
      <button type="button" className="vo-btn vo-spk" aria-pressed={sp.on} data-speaking={sp.speaking}
        aria-label="Read replies aloud" data-tip={sp.speaking ? "Stop speaking" : sp.on ? "Read aloud: on" : "Read aloud: off"}
        onClick={() => setSpeaker(sp.speaking ? false : !sp.on)}>
        <Icon name="volume-2" />
      </button>
      <span className="vo-setw" ref={pop}>
        <button type="button" className="vo-btn vo-set" aria-expanded={open} aria-haspopup="dialog" aria-label="Voice settings" data-tip="Voice settings" onClick={() => setOpen((v) => !v)}>
          <svg className="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" />
          </svg>
        </button>
        {open && (
          <span className="vo-pop" role="dialog" aria-label="Voice settings">
            <VoiceSettings live={on} />
          </span>
        )}
      </span>
      </span>
    </>
  );
}

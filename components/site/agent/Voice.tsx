"use client";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyEvent } from "react";
import { Icon } from "../Glyph";
import { RATE_MAX, RATE_MIN, VOICES, VOICE_GROUPS, VOICE_PROVIDERS, elevenOn, ttsVoice, type Voice as VoiceInfo } from "@/lib/voice";
import { setSpeaker, setVoicePrefs, speak, stopSpeaking, useSpeaker } from "./speech";
import { RESUME_KEY, keepLive, liveActive, liveLevels, livePhase, startLive, stopLive, tuneLive, unmuteLive, useLive, type LiveHandlers, type Phase } from "./live";
import { play, setSfx, useSfx } from "./sfx";
import { useVoice } from "./useVoice";
import { startPageFeed } from "./pageFeed";
import { tourRunning } from "./tour";
import { setCopilot, startCopilot, useCopilot, useCopilotHint } from "./copilot";
import { useSite } from "../SiteProvider";
import { pulseEnd, pulseTick, pulseTool } from "./pulse";
import Standby from "./Standby";
import { escElsewhere } from "./keys";
import { VOICE_START } from "./voiceHint";
import "./voice.css";

const PREVIEW = "Hi, I'm RAG, Rithvik's agent. Ask me anything about his work.";
const PHASE_TEXT: Record<Phase, string> = { off: "", connecting: "Connecting…", switching: "One moment…", ready: "Go ahead, I'm listening", listening: "Listening…", thinking: "Thinking…", speaking: "Speaking…", resting: "Resting, just start talking", error: "" };

/** The picker's sections: OpenAI's voices, then (where ElevenLabs is on) ElevenLabs', each split by presentation. */
function voiceSections() {
  const both = elevenOn();
  return VOICE_PROVIDERS.filter((p) => p.id === "openai" || both).flatMap((p) => VOICE_GROUPS.map((g) => ({
    key: `${p.id}-${g.id}`, label: both ? `${p.label} · ${g.label}` : g.label,
    voices: VOICES.filter((v) => v.provider === p.id && v.group === g.id) as readonly VoiceInfo[],
  }))).filter((x) => x.voices.length);
}

/** The voice picker: one radiogroup in a short scrolling box, its chips under Feminine / Masculine / Neutral labels
 *  (per provider when ElevenLabs is on).
 *  A roving tabindex keeps it one tab stop; the arrow keys move through every voice in display order (across groups),
 *  picking as they go, and Home/End jump to the ends. Opening it scrolls the current pick into view. */
function VoiceChips({ value }: { value: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const sections = voiceSections();
  const flat = sections.flatMap((x) => x.voices);
  useEffect(() => {
    const b = box.current, c = b?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (b && c) b.scrollTop = Math.max(0, c.offsetTop - b.offsetTop - b.clientHeight / 2); // the box only: scrollIntoView could move the page
  }, []); // once, on open: later picks are made in view
  const onKey = (e: ReactKeyEvent<HTMLSpanElement>) => {
    const i = flat.findIndex((v) => v.id === value);
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? flat.length - 1 : step ? (i + step + flat.length) % flat.length : -1;
    if (to < 0) return;
    e.preventDefault(); // the arrows would otherwise scroll the box under the focus
    setVoicePrefs({ voice: flat[to].id });
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-voice="${flat[to].id}"]`)?.focus();
  };
  return (
    <span className="vo-voices" ref={box} role="radiogroup" aria-label="Voice" onKeyDown={onKey}>
      {sections.map((g) => (
        <span key={g.key} className="vo-vgroup" role="group" aria-labelledby={`vo-vg-${g.key}`}>
          <span className="vo-vk" id={`vo-vg-${g.key}`}>{g.label}</span>
          <span className="vo-chips">
            {g.voices.map((v) => (
              <button key={v.id} type="button" role="radio" data-voice={v.id} aria-checked={value === v.id} tabIndex={value === v.id ? 0 : -1}
                title={v.note} onClick={() => setVoicePrefs({ voice: v.id })}>{v.id}</button>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Voice controls for the agent bar. One voice system: the visitor's voice, style and speed picks drive both modes.
 *  - voice mode: a live, full-duplex conversation (./live) that can use the site's tools, transcripts flowing into the
 *    log through `live`, with a reactive orb (it swells with the visitor's voice and the agent's, swirls while thinking);
 *  - the mic: hold-to-talk dictation into the prompt (tap on touch; hold Space in the empty prompt);
 *  - the speaker: read typed answers aloud, with a picker for voice, style and speed.
 *  `reveal`, passed only while the chat panel is closed, reopens it: in voice mode the stage takes the prompt's place,
 *  so the prompt's own click-to-open is gone and the stage (and its "Show chat" button) offers it instead. */
export default function Voice({ onTranscript, live, reveal }: { onTranscript: (text: string) => void; live: LiveHandlers; reveal?: () => void }) {
  const { state, message, meterRef, start, stop } = useVoice(onTranscript);
  const sp = useSpeaker();
  const sfx = useSfx();
  const copilot = useCopilot();
  const hint = useCopilotHint(); // a co-pilot offer shown while the session rests
  const { content } = useSite();
  const lv = useLive();
  // a soft tick when voice mode is about to end by itself, so a visitor looking elsewhere notices the warning
  useEffect(() => { if (lv.warning) play("tick"); }, [lv.warning]);
  const on = lv.phase !== "off" && lv.phase !== "error";
  const [open, setOpen] = useState(false);
  const picked: VoiceInfo = VOICES.find((v) => v.id === sp.voice) ?? VOICES[0];
  const pop = useRef<HTMLSpanElement>(null);
  const orb = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const liveBtn = useRef<HTMLButtonElement>(null);
  const handlers = useRef(live);
  useEffect(() => { handlers.current = live; });
  const busy = state === "listening" || state === "transcribing";
  const keys = useRef({ busy, speaking: sp.speaking, on });
  const heldKey = useRef(false);
  useEffect(() => { keys.current = { busy, speaking: sp.speaking, on }; });

  // The orb's frame loop: levels -> --lvl / --out on the bar (the bar's glow and the orb both read them), phase -> data-phase.
  useEffect(() => {
    if (!on) return;
    const bar = orb.current?.closest<HTMLElement>(".agent-bar");
    // the stage hides the prompt: focus left in it would swallow keys (T for the next look) into a field nobody sees
    if (document.activeElement?.classList.contains("ab-input") && bar?.contains(document.activeElement)) liveBtn.current?.focus({ preventScroll: true });
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, mic = 0, out = 0, last: Phase | "" = "";
    const tick = () => {
      const l = liveLevels(), ph = livePhase();
      pulseTick(l.out, ph); // the living site: the page breathes with RAG's voice (./pulse; this loop is its only clock)
      mic += (l.mic - mic) * 0.35; out += (l.out - out) * 0.35; // smoothed, so the orb breathes instead of flickering
      if (!still && bar) { bar.style.setProperty("--lvl", mic.toFixed(3)); bar.style.setProperty("--out", out.toFixed(3)); }
      if (ph !== last) {
        last = ph;
        bar?.setAttribute("data-live", ph);
        if (label.current) label.current.textContent = PHASE_TEXT[ph];
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); pulseEnd(); bar?.removeAttribute("data-live"); bar?.style.removeProperty("--lvl"); bar?.style.removeProperty("--out"); };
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
        <span className="vo-stage" aria-live="polite" data-reveal={reveal ? "" : undefined}
          onClick={reveal && ((e) => { if (!(e.target as Element).closest("button")) reveal(); })}>
          <span className="vo-orb" ref={orb} aria-hidden="true" onClick={unmuteLive}><i /><i /><i /></span>
          <span className="vo-eq" aria-hidden="true">{[0, 1, 2, 3, 4].map((k) => <i key={k} style={{ ["--k" as string]: k }} />)}</span>
          {lv.muted
            ? <button type="button" className="vo-unmute" onClick={unmuteLive}>Tap to hear RAG</button>
            : <><span className="vo-phase" ref={label} hidden={!!(hint || lv.warning)}>{PHASE_TEXT[lv.phase]}</span>
              {/* a warning before voice mode ends by itself wins over the co-pilot's offer: both are their own nodes,
                  since the frame loop writes the label's text */}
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
        {on ? <Icon name="x" /> : <i className="vo-seed" aria-hidden="true" />}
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
            {/* on phones the capsule keeps only voice mode and this popover, so read-aloud moves in here */}
            <label className="vo-k vo-aloud"><input type="checkbox" checked={sp.on} onChange={(e) => setSpeaker(e.target.checked)} /> Read replies aloud</label>
            <label className="vo-k vo-sfx" title="Soft clicks and chimes when RAG acts on the page">
              <input type="checkbox" checked={sfx} onChange={(e) => setSfx(e.target.checked)} /> <Icon name="volume-2" /> Sound effects
            </label>
            <label className="vo-k vo-sfx" title="In voice mode RAG may offer help now and then (three times at most), like explaining what you highlighted">
              <input type="checkbox" checked={copilot} onChange={(e) => setCopilot(e.target.checked)} /> <Icon name="mouse-pointer-2" /> Co-pilot remarks
            </label>
            <span className="vo-k">Voice</span>
            <VoiceChips value={sp.voice} />
            <span className="vo-note">{picked.note}</span>
            {picked.provider === "openai" && !picked.tts && <span className="vo-note">Read-aloud uses <span className="vo-cap">{ttsVoice(picked.id)}</span> for this voice</span>}
            {on && <span className="vo-note">Switching voice reconnects for a second</span>}
            <label className="vo-k vo-rate">Speed <b>{sp.rate.toFixed(2)}x</b>
              <input type="range" min={RATE_MIN} max={RATE_MAX} step={0.05} value={sp.rate} onChange={(e) => setVoicePrefs({ rate: +e.target.value })} />
            </label>
            {/* during voice mode the live voice is the preview; read-aloud would talk over it */}
            <button type="button" className="vo-try" disabled={on} onClick={() => (sp.speaking ? stopSpeaking() : void speak(PREVIEW, true))}>{on ? "Live now" : sp.speaking ? "Stop" : "Preview"}</button>
          </span>
        )}
      </span>
      </span>
    </>
  );
}

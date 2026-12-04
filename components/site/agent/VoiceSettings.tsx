"use client";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyEvent } from "react";
import { RATE_MAX, RATE_MIN, VOICES, VOICE_GROUPS, VOICE_PROVIDERS, elevenOn, ttsVoice, voiceOf, type Voice as VoiceInfo, type VoiceGroup, type VoiceProvider } from "@/lib/voice";
import { previewVoice, setSpeaker, setVoicePrefs, speechAudio, stopSpeaking, useSpeaker } from "./speech";
import { setSfx, useSfx } from "./sfx";
import { setCopilot, useCopilot } from "./copilot";
import { BlobThumb, LiveBlob } from "./VoiceBlob";
import { MATERIALS, blobOf, spring, type BlobFrame } from "@/lib/voice-blob";
import { SILENT, TUNE, follow, follower } from "@/lib/voice-audio";

const COLS = 5;
const PROVIDER_LABEL: Record<VoiceProvider, string> = { openai: "GPT-Live 1.1", elevenlabs: "ElevenLabs v4" };

/** The header blob's motion, from the clip or read-aloud actually playing (speechAudio, mapped by lib/voice-audio
 *  follow, then soft springs): still through a clip's leading silence, swelling with its loudness, a gentle lift per
 *  syllable. Nothing playing, or nothing tapped: a calm resting surface. */
function useHeroDrive(voice: string): (t: number) => BlobFrame {
  const st = useRef({ f: follower(), sc: { x: 1, v: 0 }, sq: { x: 0, v: 0 }, spike: { x: 0, v: 0 }, amp: { x: TUNE.ampRest, v: 0 }, ax: 0, clock: 0, last: 0 });
  return (t) => {
    const s = st.current, { k, damp } = TUNE.spring;
    const dt = s.last && t > s.last ? Math.min(0.05, t - s.last) : 1 / 60;
    s.last = t;
    const m = follow(s.f, speechAudio() ?? SILENT, dt);
    s.ax += (m.turn - s.ax) * 0.05;
    spring(s.sc, m.scale, k, damp); spring(s.sq, m.sq, k, damp); spring(s.amp, m.amp, k, damp);
    spring(s.spike, m.spike, k, damp); s.spike.x = Math.max(0, s.spike.x);
    s.clock += dt * m.flow;
    return { ...blobOf(voice), amp: s.amp.x, scale: s.sc.x, lift: 0, sq: s.sq.x, clock: s.clock, spike: s.spike.x, ax: s.ax, bands: m.fine }; // the clip's own spectrum carves the surface
  };
}

/** One on/off switch row (role=switch), for read-aloud, sounds and co-pilot. */
function Toggle({ on, label, title, className, flip }: { on: boolean; label: string; title?: string; className?: string; flip: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} title={title} className={`vs-sw ${className ?? ""}`} onClick={() => flip(!on)}>
      <span className="vs-track" aria-hidden="true"><span /></span>{label}
    </button>
  );
}

/** The voice settings card: the picked voice large and alive (with a preview), a provider switch (when ElevenLabs is
 *  on), presentation filters, and every voice as a grid of its shape (a radiogroup with arrow keys: left/right by one,
 *  up/down by a row), then speed and the switches. `live`: voice mode is on, so the live voice is the preview. */
export default function VoiceSettings({ live }: { live: boolean }) {
  const sp = useSpeaker();
  const sfx = useSfx();
  const copilot = useCopilot();
  const picked: VoiceInfo = voiceOf(sp.voice);
  const both = elevenOn();
  const [provider, setProvider] = useState<VoiceProvider>(both ? picked.provider : "openai");
  const [group, setGroup] = useState<VoiceGroup | "all">("all");
  const shown = (VOICES as readonly VoiceInfo[]).filter((v) => v.provider === provider && (group === "all" || v.group === group));
  const grid = useRef<HTMLDivElement>(null);
  const drive = useHeroDrive(picked.id);

  // opening scrolls the pick into view inside the grid (the grid only: scrollIntoView could move the page)
  useEffect(() => {
    const g = grid.current, c = g?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (g && c) g.scrollTop = Math.max(0, c.offsetTop - g.offsetTop - g.clientHeight / 2);
  }, []);

  const pick = (id: string) => setVoicePrefs({ voice: id });
  const onKey = (e: ReactKeyEvent<HTMLDivElement>) => {
    const i = Math.max(0, shown.findIndex((v) => v.id === sp.voice));
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key] ?? 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? shown.length - 1 : step ? Math.min(shown.length - 1, Math.max(0, i + step)) : -1;
    if (to < 0 || !shown[to]) return;
    e.preventDefault(); // the arrows would otherwise scroll the grid under the focus
    pick(shown[to].id);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-voice="${shown[to].id}"]`)?.focus();
  };
  // the roving tab stop: the pick when it is shown, else the first shown voice
  const stop = shown.some((v) => v.id === sp.voice) ? sp.voice : shown[0]?.id;

  return (
    <>
      <div className="vs-hero">
        {/* live while voice mode is off; during voice mode the stage has the live blob, so the header shows its still */}
        <span className="vs-halo" aria-hidden="true">{live ? <BlobThumb voice={picked.id} size={104} /> : <LiveBlob voice={picked.id} size={104} drive={drive} />}</span>
        <div className="vs-who">
          <span className="vs-name">{picked.id}</span>
          <span className="vs-note">{picked.note}</span>
          <span className="vs-meta">
            <span className="vs-badge">{MATERIALS[blobOf(picked.id).mat]}</span>
            <span className="vs-badge vs-dim">{PROVIDER_LABEL[picked.provider]}</span>
            {/* during voice mode the live voice is the preview; read-aloud would talk over it */}
            <button type="button" className="vs-play" disabled={live} aria-label={live ? "Voice mode is on" : sp.speaking ? "Stop the preview" : "Preview this voice"}
              onClick={() => (sp.speaking ? stopSpeaking() : void previewVoice(picked.id))}>
              <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">{sp.speaking ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor" /> : <path d="M7 4l13 8-13 8z" fill="currentColor" />}</svg>
            </button>
          </span>
        </div>
      </div>

      {both && (
        <div className="vs-seg" role="group" aria-label="Voice provider">
          {VOICE_PROVIDERS.map((p) => (
            <button key={p.id} type="button" aria-pressed={provider === p.id} onClick={() => setProvider(p.id)}>
              {PROVIDER_LABEL[p.id].replace(/ v4$/, "")}<span>{VOICES.filter((v) => v.provider === p.id).length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="vs-pills" role="group" aria-label="Filter voices">
        {[{ id: "all" as const, label: "All" }, ...VOICE_GROUPS].map((g) => (
          <button key={g.id} type="button" aria-pressed={group === g.id} onClick={() => setGroup(g.id)}>{g.label}</button>
        ))}
      </div>

      <div className="vs-grid" ref={grid} role="radiogroup" aria-label="Voice" onKeyDown={onKey}>
        {shown.map((v) => (
          <button key={v.id} type="button" role="radio" className="vs-tile" data-voice={v.id} aria-checked={v.id === sp.voice} tabIndex={v.id === stop ? 0 : -1}
            title={`${v.note} · ${MATERIALS[blobOf(v.id).mat]}`} onClick={() => pick(v.id)}>
            <BlobThumb voice={v.id} size={50} />
            <span>{v.id}</span>
          </button>
        ))}
      </div>

      {picked.provider === "openai" && !picked.tts && <span className="vs-fine">Read-aloud uses <span className="vo-cap">{ttsVoice(picked.id)}</span> for this voice</span>}
      {live && <span className="vs-fine">Switching voice reconnects for a second</span>}

      <label className="vs-rate">
        <span>Speed</span><b>{sp.rate.toFixed(2)}×</b>
        <input type="range" min={RATE_MIN} max={RATE_MAX} step={0.05} value={sp.rate} onChange={(e) => setVoicePrefs({ rate: +e.target.value })} />
      </label>

      <div className="vs-sws">
        {/* on phones the capsule keeps only voice mode and this card, so read-aloud moves in here */}
        <Toggle on={sp.on} label="Read aloud" className="vs-aloud" flip={setSpeaker} />
        <Toggle on={sfx} label="Sounds" title="Soft clicks and chimes when RAG acts on the page" flip={setSfx} />
        <Toggle on={copilot} label="Co-pilot" title="In voice mode RAG may offer help now and then (three times at most), like explaining what you highlighted" flip={setCopilot} />
      </div>
    </>
  );
}

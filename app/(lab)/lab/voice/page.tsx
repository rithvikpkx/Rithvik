"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Geist, Geist_Mono } from "next/font/google";
import "@/app/(v7)/core.css";
import "@/components/site/tether/tether.css";
import "@/components/site/agent/agent.css";
import "@/components/site/agent/voice.css";
import "@/designs/classic/classic.css";
import "@/designs/lumen/lumen.css";
import "@/designs/lucid/lucid.css";
import SiteProvider from "@/components/site/SiteProvider";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { Icon } from "@/components/site/Glyph";
import { fixture } from "@/lib/content/fixture";
import { setVoice as setShaderVoice } from "@/lib/shader/runtime";
import { META as lumen } from "@/designs/lumen/meta";
import { META as lucid } from "@/designs/lucid/meta";
import { VOICES, VOICE_GROUPS, previewUrl, type Voice, type VoiceGroup } from "@/lib/voice";
import { SILENT, follow, follower, lag, lagLine, readBands } from "@/lib/voice-audio";
import type { Phase } from "@/components/site/agent/live";
import { VIZ, type Draw, type OnFrame, type VizFrame, type VizKind } from "./viz";
import "./lab.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const LOOKS = { classic: "Classic", lumen: "Lumen", lucid: "Lucid" } as const;
type Look = keyof typeof LOOKS;
/** Each look's own background shader, full screen here (Lumen's normally sits in its hero). */
const SPECS = { classic: undefined, lumen: { ...lumen.shader!, host: undefined }, lucid: lucid.shader };
type Breath = "off" | "today" | "strong";
const WORD: Record<Phase, string> = { off: "", connecting: "Connecting", switching: "One moment", ready: "Ready", listening: "Listening", thinking: "Thinking", speaking: "Speaking", resting: "Resting", error: "" };
const GPT_VOICES = (VOICES as readonly Voice[]).filter((v) => v.provider === "openai");
const HEARD = 0.05; // above this loudness someone is talking

/** The page's audio, outside React: one context, an analyser per side, and the clip or mic feeding each. */
type Rig = { ac: AudioContext; rag: AnalyserNode; you: AnalyserNode; clip?: HTMLAudioElement; mic?: MediaStream };

const Glyph = ({ phase }: { phase: Phase }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {phase === "speaking" ? <path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
      : phase === "thinking" || phase === "connecting" ? <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.4" />
      : phase === "resting" ? <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
      : <><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3" /></>}
  </svg>
);

/** The stage inside a bar: icon, word and one option's animation. */
function Stage({ kind, phase, onFrame, word = true }: { kind: VizKind; phase: Phase; onFrame: OnFrame; word?: boolean }) {
  const { C } = VIZ[kind], ring = kind === "ring";
  return (
    <span className="vz" data-phase={phase} data-you={phase === "listening" ? "" : undefined}>
      {kind === "edge" && <C onFrame={onFrame} />}
      {(word || ring) && <span className="vz-ic">{ring && <C onFrame={onFrame} />}<Glyph phase={phase} /></span>}
      {word && <span className="vz-word">{WORD[phase]}</span>}
      <span className="vz-fx" aria-hidden="true">{!ring && kind !== "edge" && <C onFrame={onFrame} />}</span>
    </span>
  );
}

/** /lab/voice: five voice-mode animations side by side in the real agent bar, all fed by the same real audio (stored
 *  voice clips or the mic, through lib/voice-audio), plus the settings card without blobs and the page-breathing levels. */
export default function VoiceLab() {
  const [look, setLook] = useState<Look>("classic");
  const [breath, setBreath] = useState<Breath>("today");
  const [phase, setPhase] = useState<Phase>("ready");
  const [mode, setMode] = useState<"idle" | "talk" | "mic" | "clip" | "pinned">("idle");
  const [still, setStill] = useState(false);
  const [pick, setPick] = useState<VizKind>("bars");
  const [voice, setVoice] = useState("marin");
  const [group, setGroup] = useState<VoiceGroup | "all">("all");
  const [note, setNote] = useState("");
  const rig = useRef<Rig | null>(null);
  const run = useRef(0); // bumps on every start/stop, so an old conversation script stops itself
  const draws = useRef(new Set<Draw>());
  const live = useRef({ phase, mode, still, breath, look });
  useEffect(() => { live.current = { phase, mode, still, breath, look }; }, [phase, mode, still, breath, look]);
  const onFrame = useCallback<OnFrame>((d) => { draws.current.add(d); return () => { draws.current.delete(d); }; }, []);

  /** The audio rig, made inside a click so the browser lets it start. */
  const audio = (): Rig => {
    if (!rig.current) {
      const ac = new AudioContext(), rag = ac.createAnalyser(), you = ac.createAnalyser();
      for (const a of [rag, you]) { a.fftSize = 2048; a.smoothingTimeConstant = 0.5; }
      rig.current = { ac, rag, you };
    }
    void rig.current.ac.resume();
    return rig.current;
  };
  /** Stops whatever feeds the page. */
  const halt = useCallback(() => {
    run.current++;
    const r = rig.current;
    r?.clip?.pause();
    r?.mic?.getTracks().forEach((t) => t.stop());
    if (r) r.clip = r.mic = undefined;
    setMode("idle"); setPhase("ready"); setNote("");
  }, []);
  /** Plays a voice's stored clip through one side's analyser; resolves when it ends or is stopped. */
  const play = (id: string, side: "rag" | "you") => new Promise<void>((done) => {
    const r = audio(), el = new Audio(previewUrl(id)), src = r.ac.createMediaElementSource(el);
    src.connect(r[side]); src.connect(r.ac.destination);
    r.clip = el;
    const end = () => { src.disconnect(); done(); };
    el.onended = el.onpause = el.onerror = end;
    el.play().catch(end);
  });

  /** You and RAG take turns, with the pauses a real session has. Loops until stopped. */
  const converse = async () => {
    halt(); audio();
    const me = run.current, on = () => run.current === me, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    setMode("talk");
    const steps: [Phase, number | "you" | "rag"][] = [["connecting", 1100], ["ready", 800], ["listening", "you"], ["thinking", 1500], ["speaking", "rag"], ["ready", 900], ["resting", 2200]];
    while (on()) for (const [p, x] of steps) {
      if (!on()) return;
      setPhase(p);
      await (typeof x === "number" ? wait(x) : play(x === "you" ? "cedar" : "marin", x));
    }
  };
  /** Your own voice on the visitor's side (nothing is recorded or sent). */
  const startMic = async () => {
    halt();
    const r = audio(), me = run.current;
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (run.current !== me) { mic.getTracks().forEach((t) => t.stop()); return; }
      r.mic = mic;
      r.ac.createMediaStreamSource(mic).connect(r.you); // listen only: never routed to the speakers
      setMode("mic"); setNote("Say something. Nothing is recorded or sent.");
    } catch { setNote("The browser didn't allow the microphone."); }
  };
  /** The settings card's preview: the picked voice, as RAG. */
  const preview = async (id: string) => {
    halt();
    const me = run.current;
    setMode("clip"); setPhase("speaking");
    await play(id, "rag");
    if (run.current === me) halt();
  };
  const pin = (p: Phase) => { halt(); setMode("pinned"); setPhase(p); };

  // the look, as the real site sets it on <html>
  useEffect(() => {
    const h = document.documentElement;
    h.classList.add(sans.variable, mono.variable);
    h.dataset.design = look;
    h.toggleAttribute("data-strong", breath === "strong");
  }, [look, breath]);

  // the page's one frame loop: read the audio, follow it, hand the same frame to every option and to the page breathing
  useEffect(() => {
    const ragF = follower(), youF = follower(), ragLag = lagLine(), html = document.documentElement;
    let raf = 0, last = 0, quiet = 0, low = 0, mid = 0, high = 0;
    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      const t = ms / 1000, dt = last ? Math.min(0.1, t - last) : 0.016, r = rig.current, s = live.current;
      last = t;
      const calm = s.still || matchMedia("(prefers-reduced-motion: reduce)").matches;
      const late = r ? Math.min(0.3, (r.ac.outputLatency || 0) + (r.ac.baseLatency || 0)) : 0;
      const ragB = r ? lag(ragLag, t, readBands(r.rag), late) : SILENT, youB = r ? readBands(r.you) : SILENT;
      const a = follow(ragF, ragB, dt), b = follow(youF, youB, dt);
      if (s.mode === "mic") { // your voice decides the phase, with a short hold so word gaps don't flicker
        quiet = b.level > HEARD ? 0 : quiet + dt;
        const p: Phase = quiet < 0.7 ? "listening" : "ready";
        if (p !== s.phase) { s.phase = p; setPhase(p); }
      }
      const you = s.phase === "listening", m = you ? b : a, raw = you ? youB : ragB, k = 1 - Math.exp(-dt / 0.06);
      low += (raw.low - low) * k; mid += (raw.mid - mid) * k; high += (raw.high - high) * k;
      const f: VizFrame = calm ? { phase: s.phase, you, lvl: 0.35, low: 0.4, mid: 0.25, high: 0, fine: m.fine.map((_, i) => 0.8 - i * 0.05), t: 0, dt, still: true }
        : { phase: s.phase, you, lvl: m.level, low, mid, high, fine: m.fine, t, dt, still: false };
      draws.current.forEach((d) => d(f));
      const out = s.breath === "off" || calm || s.phase !== "speaking" ? 0 : Math.min(1, a.level * 1.3);
      setShaderVoice(out ? [out * (s.breath === "strong" ? 5 : 1), 0, 0, 0] : null);
      const css = s.look === "classic" && out > 0.01;
      html.toggleAttribute("data-rag-live", css);
      if (css) html.style.setProperty("--rag-out", out.toFixed(2)); else html.style.removeProperty("--rag-out");
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setShaderVoice(null); };
  }, []);
  useEffect(() => () => { halt(); void rig.current?.ac.close(); rig.current = null; }, [halt]);

  const picked = GPT_VOICES.find((v) => v.id === voice) ?? GPT_VOICES[0];
  const busy = mode !== "idle";
  return (
    <SiteProvider content={fixture} overlays={null}>
      <ShaderCanvas spec={SPECS[look]} dark={look !== "classic"} />
      <main className="vl">
        <div>
          <h1>Voice mode: pick an animation</h1>
          <p>All five follow the same real audio. RAG is in the accent colour, you are in grey.</p>
        </div>
        <div className="vl-ctl">
          <span>
            <button type="button" className="go" onClick={() => (mode === "talk" ? halt() : void converse())}>{mode === "talk" ? "Stop" : "Play a conversation"}</button>
            <button type="button" aria-pressed={mode === "mic"} onClick={() => (mode === "mic" ? halt() : void startMic())}>Use my mic</button>
          </span>
          <span><em>Look</em>{(Object.keys(LOOKS) as Look[]).map((l) => <button key={l} type="button" aria-pressed={look === l} onClick={() => setLook(l)}>{LOOKS[l]}</button>)}</span>
          <span><em>Page breathing</em>{([["off", "Off"], ["today", "Today"], ["strong", "Stronger"]] as const).map(([b, n]) => <button key={b} type="button" aria-pressed={breath === b} onClick={() => setBreath(b)}>{n}</button>)}</span>
          <span><em>Hold on</em>{(["connecting", "ready", "thinking", "resting"] as const).map((p) => <button key={p} type="button" aria-pressed={mode === "pinned" && phase === p} onClick={() => pin(p)}>{WORD[p]}</button>)}</span>
          <span><button type="button" aria-pressed={still} onClick={() => setStill(!still)}>Reduced motion</button></span>
          {note && <span role="status">{note}</span>}
        </div>
        <div className="vl-main">
          <div className="vl-opts">
            {(Object.keys(VIZ) as VizKind[]).map((k) => (
              <section key={k} className="vl-opt" data-kind={k}>
                <header><b>{VIZ[k].name}</b><span>{VIZ[k].about}</span><button type="button" aria-pressed={pick === k} onClick={() => setPick(k)}>{pick === k ? "In the card" : "Show in card"}</button></header>
                <div className="agent"><div className="agent-bar">
                  <Stage kind={k} phase={phase} onFrame={onFrame} />
                  <span className="vo-cap" aria-hidden="true"><span className="vo-btn"><Icon name="x" /></span><span className="vo-btn"><Icon name="volume-2" /></span></span>
                </div></div>
              </section>
            ))}
          </div>
          <div className="vl-side">
            <div className="ly-hero"><figure className="pt"><div className="pt-photo"><Image src="/images/rithvik.jpeg" alt="" fill sizes="232px" /></div></figure></div>
            <div className="agent"><div className="vo-pop vs-card">
              <div className="vc-now">
                <div className="vs-who"><span className="vs-name">{picked.id}</span><span className="vs-note">{picked.note}</span></div>
                <button type="button" className="vs-play" aria-label={mode === "clip" ? "Stop the preview" : "Preview this voice"} onClick={() => (mode === "clip" ? halt() : void preview(picked.id))}><Icon name={mode === "clip" ? "square" : "play"} /></button>
                <Stage kind={pick} phase={phase} onFrame={onFrame} word={false} />
              </div>
              <div className="vs-pills" role="group" aria-label="Filter voices">
                {[{ id: "all" as const, label: "All" }, ...VOICE_GROUPS].map((g) => <button key={g.id} type="button" aria-pressed={group === g.id} onClick={() => setGroup(g.id)}>{g.label}</button>)}
              </div>
              <div className="vc-list" role="radiogroup" aria-label="Voice">
                {GPT_VOICES.filter((v) => group === "all" || v.group === group).map((v) => (
                  <button key={v.id} type="button" role="radio" aria-checked={v.id === voice} onClick={() => { setVoice(v.id); if (!busy || mode === "clip") void preview(v.id); }}><span>{v.id}</span><span>{v.note}</span></button>
                ))}
              </div>
            </div></div>
          </div>
        </div>
      </main>
    </SiteProvider>
  );
}

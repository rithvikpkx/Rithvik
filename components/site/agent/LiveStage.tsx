"use client";
import { useEffect, useId, useRef, useState } from "react";
import { blobOf, ribbon, spring, type BlobFrame } from "@/lib/voice-blob";
import { FINE, TUNE, follow, follower } from "@/lib/voice-audio";
import { liveAudio, liveLevels, livePhase, type Phase } from "./live";
import { pulseEnd, pulseTick } from "./pulse";
import { attachBlob, detachBlob, drawBlob } from "./blob";
import { BlobSwatch, stillNow } from "./VoiceBlob";
import "./voice.css";

/** What a screen reader hears for each phase (the stage itself shows it in motion, not words). */
const PHASE_TEXT: Record<Phase, string> = { off: "", connecting: "Connecting", switching: "One moment", ready: "Go ahead, I'm listening", listening: "Listening", thinking: "Thinking", speaking: "Speaking", resting: "Resting, just start talking", error: "" };
const HIST = 64; // ribbon samples: about four seconds of conversation at one sample every other frame
const RW = 400, RMID = 32, RAMP = 28; // ribbon box (viewBox units)
const BLOB_PX = 96; // the blob's canvas (CSS px); it spills past the bar's height on purpose

/** Where the stage reads the session from: ./live in the site, a simulation or a preview clip in /lab/voice. `levels`
 *  drive the phase-facing bits (ribbon, glow, the living site); `audio` is the sound itself, which drives the blob. */
export type StageFeed = { levels: typeof liveLevels; phase: typeof livePhase; audio: typeof liveAudio };
const LIVE_FEED: StageFeed = { levels: liveLevels, phase: livePhase, audio: liveAudio };

/** The blob's resting size, surface energy and surface speed per phase (speaking and listening follow the audio). */
const BASE: Partial<Record<Phase, number>> = { connecting: 0.86, switching: 0.86, ready: 1, thinking: 0.97, resting: 0.8 };
const AMP: Partial<Record<Phase, number>> = { thinking: 0.13, resting: 0.03 };
const FLOW: Partial<Record<Phase, number>> = { thinking: 0.95, connecting: 0.8, switching: 0.8, resting: 0.25 };

/** Voice mode's stage: the picked voice's liquid blob, alive, then a ribbon of the conversation and the phase as a glyph.
 *  One frame loop (the page's only voice clock) reads the levels and the phase and:
 *  - drives the blob from the audio actually playing (liveAudio, mapped by lib/voice-audio follow): RAG's loudness
 *    swells it and speeds its surface, each syllable onset turns the wobble axis and lifts the lobes a little, the
 *    spectral tilt squashes it; the visitor's mic stirs it less and flattens it; silence is calm. Phases without a
 *    voice keep a gentle idle (ready breathes, thinking churns, resting shrinks). Soft springs (TUNE.spring) smooth it;
 *  - scrolls the ribbon (RAG above the line, the visitor below), so the turn-taking reads at a glance;
 *  - feeds the living site (pulseTick) and sets the bar's data-live / --lvl / --out / --vc1 / --vc2.
 *  Reduced motion or performance mode: one still frame; the phase still shows (glyph) and is announced. */
export default function LiveStage({ voice, onTap, feed = LIVE_FEED }: { voice: string; onTap: () => void; feed?: StageFeed }) {
  const uid = useId().replace(/:/g, "");
  const hue = Math.round(blobOf(voice).hue * 360);
  const c1 = `hsl(${hue} 80% 70%)`, c2 = `hsl(${(hue + 50) % 360} 65% 55%)`;
  const root = useRef<HTMLSpanElement>(null);
  const host = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const rag = useRef<SVGPathElement>(null);
  const you = useRef<SVGPathElement>(null);
  const voiceRef = useRef(voice);
  useEffect(() => { voiceRef.current = voice; }, [voice]);
  const [noGL, setNoGL] = useState(false);

  useEffect(() => {
    const bar = root.current?.closest<HTMLElement>(".agent-bar"), h = host.current;
    const gl = !!h && !!attachBlob(h);
    if (!gl) setNoGL(true);
    const still = stillNow();
    const hr = new Array<number>(HIST).fill(0), hy = new Array<number>(HIST).fill(0);
    const sc = { x: 1, v: 0 }, sq = { x: 0, v: 0 }, amp = { x: 0.06, v: 0 }, spike = { x: 0, v: 0 };
    const ragF = follower(), youF = follower(), { k, damp } = TUNE.spring;
    let fineR: readonly number[] = ragF.fine;
    const fineY = new Array<number>(FINE).fill(0);
    let raf = 0, mic = 0, out = 0, ax = 0, axTo = 0, clock = 0, lastT = 0, frame = 0, drawn = false, last: Phase | "" = "";
    const tick = (ms: number) => {
      const t = ms / 1000, dt = Math.min(0.05, lastT ? t - lastT : 0.016), l = feed.levels(), ph = feed.phase();
      lastT = t;
      pulseTick(l.out, ph); // the living site: the page breathes with RAG's voice (./pulse; this loop is its only clock)
      mic += (l.mic - mic) * 0.3; out += (l.out - out) * 0.3; // the bar's glow and the ribbon
      if (ph !== last) {
        last = ph;
        bar?.setAttribute("data-live", ph);
        if (label.current) label.current.textContent = PHASE_TEXT[ph];
      }
      if (!still) {
        bar?.style.setProperty("--lvl", mic.toFixed(3)); bar?.style.setProperty("--out", out.toFixed(3));
        // both voices are followed every frame, so an envelope is already settled when its phase begins
        const a = feed.audio(), r = follow(ragF, a.rag, dt), y = follow(youF, a.you, dt);
        fineR = r.fine; for (let i = 0; i < fineY.length; i++) fineY[i] = y.fine[i] * 0.5;
        const talk = ph === "speaking", hear = ph === "listening";
        axTo += (talk ? r.onset : hear ? y.onset * 0.6 : 0) * TUNE.turn; // onsets turn the wobble axis: no randomness
        ax += (axTo - ax) * 0.05;
        spring(sc, talk ? r.scale : hear ? 0.985 - (y.scale - 1) * 0.4 : BASE[ph] ?? 1, k, damp);
        spring(sq, talk ? r.sq : hear ? -0.012 - y.level * 0.015 : ph === "ready" ? 0.008 * Math.sin(t * 1.0) : 0, k, damp);
        spring(spike, talk ? r.spike : hear ? y.spike * 0.5 : 0, k, damp); spike.x = Math.max(0, spike.x);
        spring(amp, talk ? r.amp : hear ? 0.06 + y.level * 0.06 : AMP[ph] ?? 0.06, k, damp);
        clock += dt * (talk ? r.flow : hear ? 0.45 + y.level * 0.3 : FLOW[ph] ?? 0.5); // louder speech flows faster
        if (++frame % 2 === 0) { hr.shift(); hr.push(out); hy.shift(); hy.push(mic); }
        rag.current?.setAttribute("d", ribbon(hr, -1, RW, RMID, RAMP));
        you.current?.setAttribute("d", ribbon(hy, 1, RW, RMID, RAMP));
      }
      // the surface follows the voice that is talking: RAG's spectrum, or (fainter) the visitor's while listening;
      // anything else settles back to the idle blob
      const bands = still ? undefined : last === "speaking" ? fineR : last === "listening" ? fineY : undefined;
      if (gl && (!still || !drawn)) {
        drawn = true;
        const f: BlobFrame = { ...blobOf(voiceRef.current), amp: still ? 0.08 : amp.x, scale: still ? 1 : sc.x, lift: 0, sq: sq.x, clock: still ? 1.5 : clock, spike: spike.x, ax, bands };
        drawBlob(BLOB_PX, f, t);
      }
      raf = requestAnimationFrame(tick); // the phase glyph and announcements need the loop even when still
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); if (h) detachBlob(h); pulseEnd(); bar?.removeAttribute("data-live"); bar?.style.removeProperty("--lvl"); bar?.style.removeProperty("--out"); };
  }, [feed]);

  // a still blob redraws when the voice changes (the loop draws it only once)
  useEffect(() => { if (stillNow() && host.current?.firstChild) drawBlob(BLOB_PX, { ...blobOf(voice), amp: 0.08, scale: 1, lift: 0, sq: 0, clock: 1.5, spike: 0, ax: 0 }, 1.5); }, [voice]);

  // the bar's glow and edge take the voice's colours
  useEffect(() => {
    const bar = root.current?.closest<HTMLElement>(".agent-bar");
    bar?.style.setProperty("--vc1", c1); bar?.style.setProperty("--vc2", c2);
    return () => { bar?.style.removeProperty("--vc1"); bar?.style.removeProperty("--vc2"); };
  }, [c1, c2]);

  const flat = ribbon(new Array(HIST).fill(0), -1, RW, RMID, RAMP);
  return (
    <span className="ls" ref={root} style={{ ["--c1" as string]: c1, ["--c2" as string]: c2 }}>
      <span className="sr-only" ref={label} />
      {/* a tap on the blob starts sound the browser held back after a page load */}
      <span className="ls-form" aria-hidden="true" onClick={onTap}>
        <span className="ls-halo" />
        {noGL ? <BlobSwatch voice={voice} size={46} className="ls-sw" /> : <span ref={host} className="vb-live ls-blob" />}
      </span>
      <svg className="ls-rib" viewBox={`0 0 ${RW} ${RMID * 2}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}r`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor={c1} stopOpacity="0" /><stop offset=".35" stopColor={c1} stopOpacity=".9" /><stop offset="1" stopColor={c2} /></linearGradient>
          <linearGradient id={`${uid}y`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="currentColor" stopOpacity="0" /><stop offset="1" stopColor="currentColor" stopOpacity=".7" /></linearGradient>
        </defs>
        <line x1="0" y1={RMID} x2={RW} y2={RMID} className="ls-mid" />
        <path ref={rag} d={flat} fill={`url(#${uid}r)`} />
        <path ref={you} d={flat} fill={`url(#${uid}y)`} />
      </svg>
      {/* the phase as a glyph: CSS shows the one for the bar's data-live */}
      <span className="ls-glyph" aria-hidden="true">
        <svg className="g-listening" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3" /></svg>
        <svg className="g-speaking" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M11 5 6 9H3v6h3l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></svg>
        <svg className="g-thinking" viewBox="0 0 26 10"><circle cx="4" cy="5" r="2.4" fill="currentColor" /><circle cx="13" cy="5" r="2.4" fill="currentColor" /><circle cx="22" cy="5" r="2.4" fill="currentColor" /></svg>
        <svg className="g-ready" viewBox="0 0 22 22"><circle className="g-ping" cx="11" cy="11" r="8" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="11" cy="11" r="3.5" fill="currentColor" /></svg>
        <svg className="g-resting" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
        <svg className="g-connecting" viewBox="0 0 22 22"><circle cx="11" cy="11" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="14 40" strokeLinecap="round" /></svg>
      </span>
    </span>
  );
}

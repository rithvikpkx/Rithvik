"use client";
import { useEffect, useId, useRef, useState } from "react";
import { blobOf, ribbon, spring, type BlobFrame } from "@/lib/voice-blob";
import { liveLevels, livePhase, type Phase } from "./live";
import { pulseEnd, pulseTick } from "./pulse";
import { attachBlob, detachBlob, drawBlob } from "./blob";
import { BlobSwatch, stillNow } from "./VoiceBlob";
import "./voice.css";

/** What a screen reader hears for each phase (the stage itself shows it in motion, not words). */
const PHASE_TEXT: Record<Phase, string> = { off: "", connecting: "Connecting", switching: "One moment", ready: "Go ahead, I'm listening", listening: "Listening", thinking: "Thinking", speaking: "Speaking", resting: "Resting, just start talking", error: "" };
const HIST = 64; // ribbon samples: about four seconds of conversation at one sample every other frame
const RW = 400, RMID = 32, RAMP = 28; // ribbon box (viewBox units)
const BLOB_PX = 96; // the blob's canvas (CSS px); it spills past the bar's height on purpose

/** Where the stage reads the session from: ./live in the site, a simulation in /lab/voice. */
export type StageFeed = { levels: typeof liveLevels; phase: typeof livePhase };
const LIVE_FEED: StageFeed = { levels: liveLevels, phase: livePhase };

/** The blob's resting size and surface speed per phase (speaking and listening follow the voices instead). */
const BASE: Partial<Record<Phase, number>> = { connecting: 0.86, switching: 0.86, ready: 1, thinking: 0.97, resting: 0.8 };
const FLOW: Partial<Record<Phase, number>> = { thinking: 1.4, connecting: 1.1, switching: 1.1, resting: 0.3 };

/** Voice mode's stage: the picked voice's liquid blob, alive, then a ribbon of the conversation and the phase as a glyph.
 *  One frame loop (the page's only voice clock) reads the levels and the phase and:
 *  - drives the blob through soft springs: each of RAG's syllables picks a new wobble axis and swells the lobes, and
 *    louder speech makes the surface flow faster; listening flattens it a touch; thinking churns; resting shrinks;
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
    const sc = { x: 1, v: 0 }, lift = { x: 0, v: 0 }, sq = { x: 0, v: 0 }, amp = { x: 0, v: 0 }, spike = { x: 0, v: 0 };
    let raf = 0, mic = 0, out = 0, bm = 0, bo = 0, prev = 0, kick = 0, ax = 0, axTo = 0, clock = 0, lastT = 0, frame = 0, drawn = false, last: Phase | "" = "";
    const tick = (ms: number) => {
      const t = ms / 1000, dt = Math.min(0.05, lastT ? t - lastT : 0.016), l = feed.levels(), ph = feed.phase();
      lastT = t;
      pulseTick(l.out, ph); // the living site: the page breathes with RAG's voice (./pulse; this loop is its only clock)
      mic += (l.mic - mic) * 0.3; out += (l.out - out) * 0.3; // the bar's glow and the ribbon
      bm += (l.mic - bm) * 0.12; bo += (l.out - bo) * 0.14; // the blob follows the phrase, not every jitter
      if (ph !== last) {
        last = ph;
        bar?.setAttribute("data-live", ph);
        if (label.current) label.current.textContent = PHASE_TEXT[ph];
      }
      if (!still) {
        bar?.style.setProperty("--lvl", mic.toFixed(3)); bar?.style.setProperty("--out", out.toFixed(3));
        // each syllable (a rise in RAG's level, at most ~4 a second): a new wobble axis, a nudge, and the lobes swell
        const rise = bo - prev; prev = bo;
        if (rise > 0.03 && t - kick > 0.22) {
          kick = t; axTo = Math.random() * 6.283;
          sq.v += (Math.random() < 0.5 ? -1 : 1) * 0.0018; lift.v += (Math.random() - 0.3) * 0.004; spike.v += 0.012 + bo * 0.025;
        }
        if (ph === "listening" && bm > 0.45 && Math.random() < 0.04) { axTo = Math.random() * 6.283; spike.v += 0.01; } // the visitor's words stir it, less
        ax += (axTo - ax) * 0.08;
        spring(sc, ph === "speaking" ? 1.005 + bo * 0.03 : ph === "listening" ? 0.985 - bm * 0.015 : BASE[ph] ?? 1, 0.025, 0.89);
        spring(lift, 0, 0.03, 0.88);
        spring(sq, ph === "listening" ? -0.015 - bm * 0.02 : ph === "ready" ? 0.01 * Math.sin(t * 1.2) : 0, 0.03, 0.88);
        spring(spike, ph === "speaking" ? bo * 0.05 : 0, 0.04, 0.86); spike.x = Math.max(0, spike.x);
        spring(amp, ph === "speaking" ? 0.1 + bo * 0.2 : ph === "listening" ? 0.08 + bm * 0.08 : ph === "thinking" ? 0.18 : ph === "resting" ? 0.03 : 0.06, 0.035, 0.82);
        clock += dt * (ph === "speaking" ? 1.1 + bo * 0.7 : ph === "listening" ? 0.9 + bm * 0.4 : FLOW[ph] ?? 0.7); // the surface flows faster while talking
        if (++frame % 2 === 0) { hr.shift(); hr.push(out); hy.shift(); hy.push(mic); }
        rag.current?.setAttribute("d", ribbon(hr, -1, RW, RMID, RAMP));
        you.current?.setAttribute("d", ribbon(hy, 1, RW, RMID, RAMP));
      }
      if (gl && (!still || !drawn)) {
        drawn = true;
        const f: BlobFrame = { ...blobOf(voiceRef.current), amp: still ? 0.08 : amp.x, scale: still ? 1 : sc.x, lift: lift.x, sq: sq.x, clock: still ? 1.5 : clock, spike: spike.x, ax };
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

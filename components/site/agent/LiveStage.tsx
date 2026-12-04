"use client";
import { useEffect, useId, useMemo, useRef } from "react";
import { voiceOf } from "@/lib/voice";
import { colorsOf, formOf, pathD, points, ribbon } from "@/lib/voice-form";
import { liveLevels, livePhase, liveSpectrum, type Phase } from "./live";
import { pulseEnd, pulseTick } from "./pulse";
import { FormBody, formPaths, stillNow, writePaths } from "./VoiceForm";
import "./voice.css";

/** What a screen reader hears for each phase (the stage itself shows it in motion, not words). */
const PHASE_TEXT: Record<Phase, string> = { off: "", connecting: "Connecting", switching: "One moment", ready: "Go ahead, I'm listening", listening: "Listening", thinking: "Thinking", speaking: "Speaking", resting: "Resting, just start talking", error: "" };
const HIST = 64; // ribbon samples: about four seconds of conversation at one sample every other frame
const RW = 400, RMID = 32, RAMP = 28; // ribbon box (viewBox units)
/** How fast the shape turns in each phase (radians per second). */
const SPIN: Partial<Record<Phase, number>> = { connecting: 0.7, switching: 0.7, ready: 0.12, listening: 0.08, thinking: 1.1, speaking: 0.35, resting: 0.04 };

/** Voice mode's stage: the picked voice's shape, alive. One frame loop (the page's only voice clock) reads the levels,
 *  the 8-band spectra and the phase from ./live and writes straight into the SVG:
 *  - speaking: the shape blooms with RAG's voice, each band a ripple of its own harmonic;
 *  - listening: it draws in with the visitor's voice while echo rings spread out;
 *  - thinking: it spins and shimmers, three dots orbiting; ready: a slow breath; resting: small and dim;
 *  - the ribbon: RAG's voice above the line, the visitor's below, scrolling, so the turn-taking reads at a glance.
 *  It also feeds the living site (pulseTick) and sets the bar's data-live / --lvl / --out / --vc1. Under reduced motion or
 *  performance mode the shape and ribbon stay still; the phase still shows (glyph, colour) and is announced. */
/** Where the stage reads the session from: ./live in the site, a simulation in /lab/voice. */
export type StageFeed = { levels: typeof liveLevels; spectrum: typeof liveSpectrum; phase: typeof livePhase };
const LIVE_FEED: StageFeed = { levels: liveLevels, spectrum: liveSpectrum, phase: livePhase };

export default function LiveStage({ voice, onTap, feed = LIVE_FEED }: { voice: string; onTap: () => void; feed?: StageFeed }) {
  const uid = useId().replace(/:/g, "");
  const ds = useMemo(() => formPaths(voice), [voice]);
  const [c1, c2] = colorsOf(formOf(voiceOf(voice).id));
  const root = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const shape = useRef<(SVGPathElement | null)[]>([]);
  const rings = useRef<(SVGPathElement | null)[]>([]);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  const rag = useRef<SVGPathElement>(null);
  const you = useRef<SVGPathElement>(null);
  const voiceRef = useRef(voice);
  useEffect(() => { voiceRef.current = voice; }, [voice]);

  useEffect(() => {
    const bar = root.current?.closest<HTMLElement>(".agent-bar");
    const still = stillNow();
    const hr = new Array<number>(HIST).fill(0), hy = new Array<number>(HIST).fill(0);
    let raf = 0, mic = 0, out = 0, frame = 0, last: Phase | "" = "";
    const tick = (ms: number) => {
      const t = ms / 1000, l = feed.levels(), ph = feed.phase();
      pulseTick(l.out, ph); // the living site: the page breathes with RAG's voice (./pulse; this loop is its only clock)
      mic += (l.mic - mic) * 0.3; out += (l.out - out) * 0.3; // smoothed, so the shape breathes instead of flickering
      if (ph !== last) {
        last = ph;
        bar?.setAttribute("data-live", ph);
        if (label.current) label.current.textContent = PHASE_TEXT[ph];
      }
      if (!still) {
        bar?.style.setProperty("--lvl", mic.toFixed(3)); bar?.style.setProperty("--out", out.toFixed(3));
        const v = voiceRef.current, f = formOf(voiceOf(v).id), sp = feed.spectrum();
        const breathe = ph === "resting" ? 0.8 + 0.03 * Math.sin(t * 0.9) : 1 + 0.035 * Math.sin(t * 1.7);
        const think = ph === "thinking" ? 0.09 : 0;
        const mod = (th: number) => {
          let r = breathe - mic * 0.12 * (1 + Math.sin(3 * th + t * 3)) + think * Math.sin((f.m + 1) * th + t * 4);
          for (let j = 0; j < sp.out.length; j++) r += sp.out[j] * (0.12 / (1 + j * 0.35)) * Math.sin((j + 2) * th + t * (1.5 + j * 0.6) + j);
          return r;
        };
        writePaths(shape.current, formPaths(v, mod, t * (SPIN[ph] ?? 0.1), 120));
        // listening: echo rings of the plain outline spread out and fade, brighter as the visitor speaks
        const base = ph === "listening" ? points(f, 64, undefined, t * (SPIN[ph] ?? 0.1)) : null;
        rings.current.forEach((el, i) => {
          if (!el) return;
          if (!base) { el.setAttribute("stroke-opacity", "0"); return; }
          const k = (t * 0.9 + i / 3) % 1;
          el.setAttribute("d", pathD(base, 50, 44 * (1.06 + k * 0.5)));
          el.setAttribute("stroke-opacity", ((1 - k) * (0.2 + mic * 0.9)).toFixed(3));
        });
        dots.current.forEach((el, i) => {
          if (!el) return;
          const a = t * 3.2 + i * 2.094;
          el.setAttribute("cx", (50 + Math.cos(a) * 49).toFixed(1)); el.setAttribute("cy", (50 + Math.sin(a) * 49).toFixed(1));
          el.setAttribute("opacity", ph === "thinking" ? "1" : "0");
        });
        if (++frame % 2 === 0) { hr.shift(); hr.push(out); hy.shift(); hy.push(mic); }
        rag.current?.setAttribute("d", ribbon(hr, -1, RW, RMID, RAMP));
        you.current?.setAttribute("d", ribbon(hy, 1, RW, RMID, RAMP));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); pulseEnd(); bar?.removeAttribute("data-live"); bar?.style.removeProperty("--lvl"); bar?.style.removeProperty("--out"); };
  }, [feed]);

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
      {/* a tap on the shape starts sound the browser held back after a page load */}
      <span className="ls-form" aria-hidden="true" onClick={onTap}>
        <span className="ls-halo" />
        <svg viewBox="0 0 100 100" className="vf" data-family={voiceOf(voice).provider}>
          {[0, 1, 2].map((i) => <path key={`r${i}`} ref={(el) => { rings.current[i] = el; }} fill="none" stroke={c1} strokeWidth="1.2" strokeOpacity="0" />)}
          <FormBody voice={voice} uid={uid} ds={ds} refs={shape} />
          {[0, 1, 2].map((i) => <circle key={`d${i}`} ref={(el) => { dots.current[i] = el; }} r="2.6" fill={c1} opacity="0" />)}
        </svg>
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

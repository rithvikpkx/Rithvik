"use client";
import { useEffect, useRef, type RefObject } from "react";
import type { Phase } from "@/components/site/agent/live";

/** One frame of the audio, as every option reads it: who is talking, how loud (0..1), the three speech bands and the
 *  12 fine bands (each 0..1), all from the real analyser. `still` is reduced motion / performance mode. */
export type VizFrame = { phase: Phase; you: boolean; lvl: number; low: number; mid: number; high: number; fine: readonly number[]; t: number; dt: number; still: boolean };
export type Draw = (f: VizFrame) => void;
export type VizKind = "bars" | "wave" | "memo" | "edge" | "ring";
/** Registers a draw function with the page's one frame loop; returns the unregister. */
export type OnFrame = (d: Draw) => () => void;

/** Subscribes `make`'s draw function for as long as the element is mounted. */
function useDraw<T extends Element>(onFrame: OnFrame, make: (el: T) => Draw): RefObject<T | null> {
  const ref = useRef<T>(null);
  const m = useRef(make);
  useEffect(() => { if (ref.current) return onFrame(m.current(ref.current)); }, [onFrame]);
  return ref;
}
const talking = (p: Phase) => p === "speaking" || p === "listening";
const waiting = (p: Phase) => p === "thinking" || p === "connecting" || p === "switching";

const HALF = 11; // bars each side of the centre one
/** Bars: mirrored about the centre, low pitch in the middle and sibilants at the ends, each on its own fine band. */
function Bars({ onFrame }: { onFrame: OnFrame }) {
  const ref = useDraw<HTMLSpanElement>(onFrame, (el) => {
    const bars = [...el.children] as HTMLElement[];
    return (f) => bars.forEach((b, i) => {
      const d = Math.abs(i - HALF), loud = Math.min(1, f.lvl * 1.5);
      const v = talking(f.phase) ? (0.3 + 0.7 * f.fine[d]) * loud * (1 - d * 0.035)
        : waiting(f.phase) && !f.still ? 0.16 * Math.max(0, Math.sin(f.t * 5 - i * 0.42)) : 0;
      b.style.transform = `scaleY(${(0.1 + v * 0.9).toFixed(3)})`;
    });
  });
  return <span className="vz-bars" ref={ref}>{Array.from({ length: HALF * 2 + 1 }, (_, i) => <i key={i} />)}</span>;
}

const WW = 400, WH = 44, WN = 72;
/** Wave: three smooth lines whose long, medium and short ripples are the low, mid and high bands; silence is a flat line. */
function Wave({ onFrame }: { onFrame: OnFrame }) {
  const ref = useDraw<SVGSVGElement>(onFrame, (el) => {
    const paths = [...el.querySelectorAll("path")];
    let clock = 0;
    return (f) => {
      if (!f.still) clock += f.dt * (2.2 + f.lvl * 5);
      const wait = waiting(f.phase) && !f.still ? 0.13 : 0;
      paths.forEach((p, k) => {
        let d = "";
        for (let i = 0; i <= WN; i++) {
          const u = i / WN, x = u * Math.PI * 2, taper = Math.sin(u * Math.PI) ** 1.6, s = clock * (1 - k * 0.22) + k * 1.1;
          const y = Math.tanh((1.15 * f.low + wait) * Math.sin(x * 2 - s) + 1.1 * f.mid * Math.sin(x * 4.2 - s * 1.7 + k) + 0.8 * f.high * Math.sin(x * 9 - s * 2.6)); // tanh: loud passages round off instead of clipping
          d += `${i ? "L" : "M"}${(u * WW).toFixed(1)} ${(WH / 2 + y * taper * (WH / 2 - 1) * (1 - k * 0.3)).toFixed(2)}`;
        }
        p.setAttribute("d", d);
      });
    };
  });
  return <svg className="vz-wave" ref={ref} viewBox={`0 0 ${WW} ${WH}`} preserveAspectRatio="none">{[0, 1, 2].map((k) => <path key={k} />)}</svg>;
}

const MN = 56, STEP = 0.065; // samples on show, seconds each: about 3.6 s of conversation
/** Voice memo: the last few seconds of both speakers scrolling left, each sample the loudest moment of its slot. */
function Memo({ onFrame }: { onFrame: OnFrame }) {
  const ref = useDraw<HTMLSpanElement>(onFrame, (el) => {
    const row = el.firstElementChild as HTMLElement, bars = [...row.children] as HTMLElement[];
    const hist = bars.map(() => ({ v: 0, you: false }));
    let acc = 0, top = 0;
    const paint = () => bars.forEach((b, i) => { b.style.transform = `scaleY(${(0.09 + hist[i].v * 0.91).toFixed(3)})`; b.toggleAttribute("data-you", hist[i].you); });
    return (f) => {
      top = Math.max(top, talking(f.phase) ? Math.min(1, f.lvl * 1.35) : 0);
      acc += f.dt;
      if (acc >= STEP) { acc %= STEP; hist.shift(); hist.push({ v: top, you: f.you }); top = 0; paint(); }
      if (!f.still) row.style.transform = `translateX(${(-(acc / STEP) * 100 / MN).toFixed(3)}%)`;
    };
  });
  return <span className="vz-memo" ref={ref}><span>{Array.from({ length: MN }, (_, i) => <i key={i} />)}</span></span>;
}

/** Edge light: a line of light on the bar's top edge, spreading from the centre with the voice, and a glow under it. */
function Edge({ onFrame }: { onFrame: OnFrame }) {
  const ref = useDraw<HTMLSpanElement>(onFrame, (el) => {
    const [line, glow] = [...el.children] as HTMLElement[];
    return (f) => {
      const wait = waiting(f.phase), v = talking(f.phase) ? Math.min(1, f.lvl * 1.4) : 0;
      line.style.transform = wait && !f.still ? `translateX(${(Math.sin(f.t * 2.4) * 32).toFixed(2)}%) scaleX(.24)` : `scaleX(${(0.1 + v * 0.9).toFixed(3)})`;
      line.style.opacity = String(wait ? 0.8 : f.phase === "resting" ? 0.25 : 0.45 + v * 0.55);
      glow.style.opacity = (v * 0.75).toFixed(3);
      glow.style.transform = `scale(${(0.45 + v * 0.55).toFixed(3)}, ${(0.4 + v * 0.6).toFixed(3)})`;
    };
  });
  return <span className="vz-edge" ref={ref}><i /><b /></span>;
}

/** Ring: the status icon's own ring grows with the voice; a softer second ring trails it. */
function Ring({ onFrame }: { onFrame: OnFrame }) {
  const ref = useDraw<HTMLSpanElement>(onFrame, (el) => {
    const [a, b] = [...el.children] as HTMLElement[];
    let slow = 0;
    return (f) => {
      const v = talking(f.phase) ? Math.min(1, f.lvl * 1.4) : waiting(f.phase) && !f.still ? 0.12 + 0.1 * Math.sin(f.t * 4) : 0;
      slow += (v - slow) * (1 - Math.exp(-f.dt / 0.16));
      a.style.transform = `scale(${(1 + v * 0.34).toFixed(3)})`;
      b.style.transform = `scale(${(1 + slow * 0.8).toFixed(3)})`;
      b.style.opacity = (0.08 + slow * 0.22).toFixed(3);
    };
  });
  return <span className="vz-ring" ref={ref}><i /><b /></span>;
}

export const VIZ: Record<VizKind, { name: string; about: string; C: (p: { onFrame: OnFrame }) => React.ReactNode }> = {
  bars: { name: "Bars", about: "Each bar follows its own slice of the voice: deep sounds in the middle, sharp ones at the ends.", C: Bars },
  wave: { name: "Wave", about: "A flowing line. Vowels make long swells, consonants add ripples, silence is flat.", C: Wave },
  memo: { name: "Voice memo", about: "The last few seconds of both speakers, scrolling past.", C: Memo },
  edge: { name: "Edge light", about: "Light spreads along the top edge as the voice gets louder.", C: Edge },
  ring: { name: "Ring", about: "The quietest one: only a ring round the icon grows.", C: Ring },
};

"use client";
import { useEffect, useId, useMemo, useRef } from "react";
import { voiceOf } from "@/lib/voice";
import { colorsOf, formOf, pathD, points } from "@/lib/voice-form";

/** Contour voices draw three nested outlines at these scales (of a 100-unit box); solid ones the first only. */
const SCALES = [44, 29, 15];

/** A voice's outline paths in a 100×100 box: one for a GPT-Live voice (solid), three for an ElevenLabs voice
 *  (contours), all from the same points so they move together. `mod` reshapes (audio, breath), `spin` turns. */
export function formPaths(voice: string, mod?: (th: number) => number, spin = 0, n = 96): string[] {
  const p = points(formOf(voiceOf(voice).id), n, mod, spin);
  return (voiceOf(voice).provider === "elevenlabs" ? SCALES : SCALES.slice(0, 1)).map((s) => pathD(p, 50, s));
}

/** The SVG body of a voiceform: gradient defs plus the paths, each with a ref so a frame loop can rewrite `d` without a
 *  React render. `uid` keeps the gradient ids unique on the page. */
export function FormBody({ voice, uid, ds, refs }: { voice: string; uid: string; ds: string[]; refs?: React.RefObject<(SVGPathElement | null)[]> }) {
  const [c1, c2] = colorsOf(formOf(voiceOf(voice).id));
  const solid = ds.length === 1;
  const set = (i: number) => (el: SVGPathElement | null) => { if (refs?.current) refs.current[i] = el; };
  return (
    <>
      <defs>
        <linearGradient id={`${uid}f`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c2} /></linearGradient>
        <radialGradient id={`${uid}g`} cx=".35" cy=".3" r=".6"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>
      {solid ? (
        <>
          <path ref={set(0)} d={ds[0]} fill={`url(#${uid}f)`} className="vf-body" />
          <path ref={set(3)} d={ds[0]} fill={`url(#${uid}g)`} className="vf-gloss" />
        </>
      ) : ds.map((d, i) => (
        <path key={i} ref={set(i)} d={d} fill={i === 0 ? `url(#${uid}f)` : "none"} fillOpacity={i === 0 ? 0.16 : undefined}
          stroke={`url(#${uid}f)`} strokeWidth={[2.6, 2, 1.6][i]} strokeOpacity={[1, 0.8, 0.6][i]} className="vf-line" />
      ))}
    </>
  );
}

/** Writes freshly computed paths into the refs (the gloss path shadows a solid body). */
export function writePaths(refs: (SVGPathElement | null)[], ds: string[]) {
  ds.forEach((d, i) => refs[i]?.setAttribute("d", d));
  if (ds.length === 1) refs[3]?.setAttribute("d", ds[0]);
}

/** True when motion should stop: reduced motion, or performance mode (html.lite). */
export const stillNow = () => typeof window === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** A voice's shape. Static by default; `animate` gives it a slow turn and breath, and `talking` a speech-like bloom
 *  (the picker's preview). Decorative: the caller labels it. */
export default function VoiceForm({ voice, size, animate = false, talking = false, className }: { voice: string; size: number; animate?: boolean; talking?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const ds = useMemo(() => formPaths(voice, undefined, 0, size > 40 ? 96 : 56), [voice, size]);
  const refs = useRef<(SVGPathElement | null)[]>([]);
  const talk = useRef(talking);
  useEffect(() => { talk.current = talking; }, [talking]);
  useEffect(() => {
    if (!animate || stillNow()) return;
    const f = formOf(voiceOf(voice).id);
    let raf = 0, env = 0;
    const tick = (ms: number) => {
      const t = ms / 1000;
      // a speech-like envelope while previewing: syllables at ~8 Hz under a slower phrase swell
      const want = talk.current ? 0.3 + 0.7 * Math.abs(Math.sin(t * 8.3)) * Math.abs(Math.sin(t * 2.1 + 1.3)) : 0;
      env += (want - env) * 0.25;
      writePaths(refs.current, formPaths(voice, (th) => 1 + 0.03 * Math.sin(t * 1.6) + env * (0.16 * Math.sin((f.k + 2) * th + t * 6) + 0.08 * Math.sin((f.m + 1) * th - t * 4)), t * (0.12 + env * 0.4)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animate, voice]);
  return (
    <svg className={`vf ${className ?? ""}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" data-family={voiceOf(voice).provider}>
      <FormBody voice={voice} uid={uid} ds={ds} refs={refs} />
    </svg>
  );
}

"use client";
import { useEffect, useRef } from "react";
import { FINE, SILENT, follow, follower, type Bands } from "@/lib/voice-audio";

/** True when motion should stop: reduced motion, or performance mode (html.lite). */
export const stillNow = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** What the bars show this frame: the sound to follow (null: nobody is talking) and whether RAG is working, which runs a
 *  small ripple along them instead. */
export type BarsFrame = { bands: Bands | null; wait?: boolean };

/** Voice bars: a row mirrored about its centre, one bar per fine band of the voice (lib/voice-audio), deep sounds in the
 *  middle and sibilants at the ends, so they move with what is actually heard. `read` is called once per frame. Reduced
 *  motion and performance mode get a fixed shape while someone talks. */
export default function VoiceBars({ read }: { read: () => BarsFrame }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fn = useRef(read);
  useEffect(() => { fn.current = read; });
  useEffect(() => {
    const bars = [...ref.current!.children] as HTMLElement[], f = follower();
    let raf = 0, last = 0;
    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      const t = ms / 1000, dt = last ? t - last : 0, { bands, wait } = fn.current(), still = stillNow();
      last = t;
      follow(f, bands ?? SILENT, dt);
      const loud = Math.min(1, f.level * 1.5);
      bars.forEach((b, i) => {
        const d = Math.abs(i - (FINE - 1));
        const v = still ? (bands ? 0.6 - d * 0.045 : 0)
          : (0.3 + 0.7 * f.fine[d]) * loud * (1 - d * 0.035) + (wait ? 0.16 * Math.max(0, Math.sin(t * 5 - i * 0.42)) : 0);
        b.style.transform = `scaleY(${(0.1 + Math.min(1, v) * 0.9).toFixed(3)})`;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <span className="vb" ref={ref} aria-hidden="true">{Array.from({ length: FINE * 2 - 1 }, (_, i) => <i key={i} />)}</span>;
}

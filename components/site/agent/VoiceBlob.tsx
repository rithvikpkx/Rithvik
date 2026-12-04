"use client";
import { useEffect, useRef, useState } from "react";
import { SHEET_COLS, sheetIndex, swatch, type BlobFrame } from "@/lib/voice-blob";
import { VOICES } from "@/lib/voice";
import { attachBlob, blobSheet, detachBlob, drawBlob } from "./blob";

/** True when motion should stop: reduced motion, or performance mode (html.lite). */
export const stillNow = () => typeof window === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** A voice's material as a small CSS chip (the voice-mode button, the invite card, and wherever WebGL2 is missing). */
export function BlobSwatch({ voice, size, className }: { voice: string; size: number; className?: string }) {
  return <span className={`vb-sw ${className ?? ""}`} aria-hidden="true" style={{ width: size, height: size, background: swatch(voice) }} />;
}

/** A voice's blob at rest, cut from the thumbnail sheet (made once per page, on the first thumbnail shown). */
export function BlobThumb({ voice, size }: { voice: string; size: number }) {
  const [sheet, setSheet] = useState<string | null>(null);
  const [none, setNone] = useState(false);
  // a frame later: the first call renders the sheet (a few ms of GPU work), so it never delays the card opening
  useEffect(() => {
    const id = requestAnimationFrame(() => { const s = blobSheet(); if (s) setSheet(s); else setNone(true); });
    return () => cancelAnimationFrame(id);
  }, []);
  if (none) return <BlobSwatch voice={voice} size={size * 0.62} className="vb-thumb-sw" />;
  const i = sheetIndex(voice), rows = Math.ceil(VOICES.length / SHEET_COLS);
  return (
    <span className="vb-thumb" aria-hidden="true" style={{ width: size, height: size, backgroundImage: sheet ? `url(${sheet})` : undefined,
      backgroundSize: `${SHEET_COLS * 100}% ${rows * 100}%`, backgroundPosition: `${((i % SHEET_COLS) / (SHEET_COLS - 1)) * 100}% ${(Math.floor(i / SHEET_COLS) / (rows - 1)) * 100}%` }} />
  );
}

/** The live blob: borrows the voice UI's WebGL2 canvas and redraws it each frame from `drive(t)` (a still frame under
 *  reduced motion or performance mode). Falls back to the swatch without WebGL2. `drive` is read through a ref, so a
 *  new closure each render costs nothing. */
export function LiveBlob({ size, drive, voice, className }: { size: number; drive: (t: number) => BlobFrame; voice: string; className?: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const fn = useRef(drive);
  useEffect(() => { fn.current = drive; });
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const h = host.current;
    if (!h) return;
    if (!attachBlob(h)) { setFallback(true); return; }
    let raf = 0;
    const tick = (ms: number) => { drawBlob(size, fn.current(ms / 1000), ms / 1000); if (!stillNow()) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); detachBlob(h); };
  }, [size]);
  // a still frame for a new voice even when the loop is off
  useEffect(() => { if (stillNow() && host.current?.firstChild) drawBlob(size, fn.current(1.5), 1.5); }, [voice, size]);
  return fallback ? <BlobSwatch voice={voice} size={size * 0.62} className={className} /> : <span ref={host} className={`vb-live ${className ?? ""}`} style={{ width: size, height: size }} aria-hidden="true" />;
}

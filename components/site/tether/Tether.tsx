"use client";
import Image from "next/image";
import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { useSite } from "../SiteProvider";
import ContactCloud from "../layout/ContactCloud";
import type { Box } from "../layout/cloud";
import { NODE, PHOTO, VIEW } from "./geometry";
import "./tether.css";

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
// where the server render puts the buttons: the reference box, the photo as the hole (the effect re-measures both)
const ORBIT: Box = { w: VIEW.w, h: VIEW.h, size: NODE, hole: { x: PHOTO.cx, y: PHOTO.cy, r: PHOTO.r } };
// the photo box as percentages of the figure, for the photo itself and for skins that ring or frame it
const BOX = { "--pt-x": pct(PHOTO.cx - PHOTO.r, VIEW.w), "--pt-y": pct(PHOTO.cy - PHOTO.r, VIEW.h), "--pt-w": pct(PHOTO.r * 2, VIEW.w) } as CSSProperties;

/** The hero portrait: the photo in the middle of a square figure, with GitHub, LinkedIn, Email and Resume floating
 *  around it as the same connected cloud as the Contact section (`ContactCloud` with the photo as its hub): they
 *  circle the photo slowly, lean toward the pointer, never cover the face, and faint spokes tie them to its rim.
 *  Under `html.lite` / reduced motion it is a still. Restyle with --pt-* tokens and .pt-* rules; the photo is never
 *  filtered unless the skin's `fx` is switched on by a click. */
export default function Tether({ id, className = "", fx: Fx }: { id: string; className?: string; fx?: ComponentType<{ on: boolean }> }) {
  const { content } = useSite();
  const ref = useRef<HTMLElement>(null);
  const [fxOn, setFxOn] = useState(false);

  // off screen, a skin's photo effect pauses its animations (photofx.css reads data-paused)
  useEffect(() => {
    const fig = ref.current;
    if (!fig) return;
    const io = new IntersectionObserver(([en]) => fig.toggleAttribute("data-paused", !en?.isIntersecting));
    io.observe(fig);
    return () => io.disconnect();
  }, []);

  const img = <Image src="/images/rithvik.jpeg" alt={content.name} fill priority={id === "hero"} sizes="(max-width: 860px) 46vw, 232px" />;
  const photo = Fx ? (
    <button type="button" className="pt-photo" data-cl-hub="" aria-pressed={fxOn} aria-label="Photo effect" onClick={() => setFxOn((v) => !v)}>
      {img}<Fx on={fxOn} />
    </button>
  ) : (
    <div className="pt-photo" data-cl-hub="">{img}</div>
  );
  return (
    <figure ref={ref} className={`pt${className ? " " + className : ""}`} style={BOX} aria-label={`${content.name} and where to reach him`}>
      <ContactCloud hub={photo} layout={ORBIT} className="cl-orbit" nodeClass={hooks} />
    </figure>
  );
}

/** The hero buttons' marker classes: the agent's cursor finds `.pt-resume` / `.pt-email`, tracking and looks `.pt-node`. */
const hooks = (k: string) => `pt-node pt-${k}`;

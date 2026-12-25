"use client";
import { Fragment, useEffect, useRef, type CSSProperties } from "react";
import PhotoFx, { PHOTO_SRC } from "@/components/site/kinetic/PhotoFx";
import { LED, STAGES, sweepMask } from "./dotmatrix";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";
const LUM_A = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0";
// alpha thresholds on luminance (discrete tables): a sample lights at all above ~6%, grows above ~40%, and again above ~70%
const TIERS = ["0 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1", "0 0 1 1 1", "0 0 0 0 0 0 0 1 1 1"];
const SWEEP = sweepMask(12);
const PHOTO = { backgroundImage: `url(${PHOTO_SRC})` };

/** One LED stage as SVG filter primitives: soften the photo to the pitch (so a dot is the average under it), sample one
 *  point per cell, colour it as an amber LED by its brightness, grow it into a square dot sized by that brightness,
 *  and add the dots' own glow. */
function Stage({ i }: { i: number }) {
  const { pitch: n, r } = STAGES[i], c = n / 2 - 1;
  return (
    <filter id={`dp-dm-${i}`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation={n * 0.28} result="soft" />
      <feFlood x={c} y={c} width="2" height="2" floodColor="#fff" result="pt" />
      <feComposite in="pt" in2="pt" operator="over" width={n} height={n} result="cellpt" />
      <feTile in="cellpt" result="grid" />
      <feComposite in="soft" in2="grid" operator="in" result="s" />
      <feColorMatrix in="s" type="matrix" values={LUM} result="gray" />
      <feComponentTransfer in="gray" result="led"><feFuncR type="table" tableValues={LED.r} /><feFuncG type="table" tableValues={LED.g} /><feFuncB type="table" tableValues={LED.b} /></feComponentTransfer>
      <feColorMatrix in="s" type="matrix" values={LUM_A} result="la" />
      {TIERS.map((t, k) => (
        <Fragment key={k}>
          <feComponentTransfer in="la" result={`t${k}`}><feFuncA type="discrete" tableValues={t} /></feComponentTransfer>
          <feComposite in="led" in2={`t${k}`} operator="in" result={`c${k}`} />
          <feMorphology in={`c${k}`} operator="dilate" radius={r[k]} result={`d${k}`} />
        </Fragment>
      ))}
      <feMerge result="dots"><feMergeNode in="d0" /><feMergeNode in="d1" /><feMergeNode in="d2" /></feMerge>
      <feGaussianBlur in="dots" stdDeviation={Math.max(1.2, n * 0.32)} result="bloom" />
      <feMerge><feMergeNode in="bloom" /><feMergeNode in="bloom" /><feMergeNode in="dots" /></feMerge>
    </filter>
  );
}

/** Departures: the photo boots up on an LED board. A click puts the portrait on a dark dot matrix, then coarse amber
 *  dots wake up in a ragged front from the bottom-left corner to the top-right, split into finer and finer dots and
 *  resolve into the sharp picture behind a faint pixel grid (CSS transitions in fx.css, staged by delay). Hovering
 *  pushes a patch back down the ladder (fine dots at its rim, coarse at its heart) and it re-resolves as the pointer
 *  leaves. SVG filters and masks over copies of the photo; no canvas. Calm: the finest dots, still. */
export default function DeparturesPortrait({ on }: { on: boolean }) {
  const probe = useRef<HTMLSpanElement>(null);

  // the hover patch: the pointer's place on the photo, and whether it is over it (the radius eases in CSS)
  useEffect(() => {
    const fx = probe.current?.parentElement, photo = fx?.closest<HTMLElement>(".pt-photo");
    if (!on || !fx || !photo) return;
    /** A mouse over the photo opens the patch where it is. */
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = photo.getBoundingClientRect();
      fx.style.setProperty("--dp-dm-x", `${(e.clientX - r.left).toFixed(1)}px`);
      fx.style.setProperty("--dp-dm-y", `${(e.clientY - r.top).toFixed(1)}px`);
      fx.dataset.dmHover = "";
    };
    /** The pointer has gone: the patch closes and the picture re-resolves. */
    const leave = () => { delete fx.dataset.dmHover; };
    photo.addEventListener("pointermove", move, { passive: true });
    photo.addEventListener("pointerleave", leave);
    return () => { photo.removeEventListener("pointermove", move); photo.removeEventListener("pointerleave", leave); leave(); };
  }, [on]);

  return (
    <PhotoFx on={on} look="departures" label="dot matrix" noPhoto>
      <svg className="pfx-defs" width="0" height="0" focusable="false" aria-hidden="true">
        {STAGES.map((_, i) => <Stage key={i} i={i} />)}
      </svg>
      <span className="dp-dm-panel" />
      {STAGES.map((s, i) => (
        <span key={i} className={`dp-dm dp-dm-${i}`} style={{ "--dp-pitch": `${s.pitch}px`, "--dp-sweep": SWEEP } as CSSProperties}>
          <i style={{ ...PHOTO, filter: `url(#dp-dm-${i})` }} />
        </span>
      ))}
      <span className="dp-dm dp-dm-3" style={{ "--dp-sweep": SWEEP } as CSSProperties}><i style={PHOTO} /></span>
      <span className="dp-dm-probe" ref={probe} />
    </PhotoFx>
  );
}

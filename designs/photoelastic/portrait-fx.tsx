"use client";
import PhotoFx from "@/components/site/kinetic/PhotoFx";
import { isoTable } from "./optics";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";
// luminance -> fringe orders 0..3, the same colours the shader's disc shows (optics.ts)
const T = isoTable(3, 64);

/** Photoelastic: the photo is loaded. Its tones become fringe orders, so the face reads as a stressed specimen in the
 *  polariscope: shadows stay black (no stress, no light), and every contour of light turns into a band of the strip's
 *  colours. Two steel jaw marks bear on the rim, and the label reads the range shown. */
export default function PhotoelasticPortrait({ on }: { on: boolean }) {
  return (
    <PhotoFx on={on} look="photoelastic" label="isochromatics · N 0–3" filter={<>
      <feColorMatrix in="SourceGraphic" type="matrix" values={LUM} />
      {/* soften the skin first, so the fringes follow the face's form rather than its pores */}
      <feGaussianBlur stdDeviation="1.2" />
      <feComponentTransfer><feFuncR type="table" tableValues={T.r} /><feFuncG type="table" tableValues={T.g} /><feFuncB type="table" tableValues={T.b} /></feComponentTransfer>
    </>}>
      <span className="pe-pfx-jaws"><i /><i /></span>
      <span className="pe-pfx-rim" />
    </PhotoFx>
  );
}

"use client";
import PhotoFx from "@/components/site/kinetic/PhotoFx";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";
const RED = "1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1"; // the noise's red channel as grey, opaque

/** Cloud Chamber: the portrait as a chamber exposure. Its light is condensed out of vapour: a field of droplets
 *  (thresholded noise) sized and lit by the face's own luminance over a faint continuous tone, in cold white on black,
 *  with a muon and an alpha crossing the plate and the chamber's 1 cm bar in the corner. */
export default function ChamberPortrait({ on }: { on: boolean }) {
  return (
    <PhotoFx on={on} look="cloudchamber" label="exposure · side lamp" filter={<>
      <feColorMatrix in="SourceGraphic" type="matrix" values={LUM} />
      <feComponentTransfer result="l"><feFuncR type="gamma" amplitude="1.15" exponent="1.7" /><feFuncG type="gamma" amplitude="1.15" exponent="1.7" /><feFuncB type="gamma" amplitude="1.15" exponent="1.7" /></feComponentTransfer>
      <feTurbulence type="fractalNoise" baseFrequency=".42" numOctaves="1" seed="11" />
      <feColorMatrix type="matrix" values={RED} />
      {/* only the noise's peaks survive: sparse round droplets */}
      <feComponentTransfer result="drops"><feFuncR type="discrete" tableValues="0 0 0 0 0 .5 1 1" /><feFuncG type="discrete" tableValues="0 0 0 0 0 .5 1 1" /><feFuncB type="discrete" tableValues="0 0 0 0 0 .5 1 1" /></feComponentTransfer>
      <feComposite in="drops" in2="l" operator="arithmetic" k1="1.25" k3=".34" k4="-.03" />
      <feComponentTransfer><feFuncR type="table" tableValues=".02 .62 .95" /><feFuncG type="table" tableValues=".03 .7 .97" /><feFuncB type="table" tableValues=".05 .8 1" /></feComponentTransfer>
    </>}>
      <span className="cc-pfx-trk" />
      <span className="cc-pfx-cm"><i />1 cm</span>
    </PhotoFx>
  );
}

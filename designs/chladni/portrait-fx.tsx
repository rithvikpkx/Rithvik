"use client";
import PhotoFx from "@/components/site/kinetic/PhotoFx";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";
// the noise as opaque grey, stretched to fill 0-1 and inverted (1.7 - 2.4n), so "tone + this - 1" is "tone - noise"
// with the alpha left at 1 (a plain subtraction would cancel the alpha too)
const DITHER = "-2.4 0 0 0 1.7 -2.4 0 0 0 1.7 -2.4 0 0 0 1.7 0 0 0 0 1";
// 0 = bare bronze, 1 = sand (the plate's own two colours)
const SAND = <><feFuncR type="table" tableValues="0.13 0.925" /><feFuncG type="table" tableValues="0.105 0.878" /><feFuncB type="table" tableValues="0.075 0.769" /></>;

/** Chladni: the portrait as a sand figure. Its tones are dithered against fine noise, so a grain lies wherever the
 *  photo is brighter than the noise under it: sand heaped on the light, bare bronze in the shade, a little continuous
 *  tone under the grains so the face still reads. It spreads from the centre like sand shaken outward. */
export default function ChladniPortrait({ on }: { on: boolean }) {
  return (
    <PhotoFx on={on} look="chladni" label="sand figure" filter={<>
      <feColorMatrix in="SourceGraphic" type="matrix" values={LUM} />
      <feComponentTransfer result="l"><feFuncR type="gamma" exponent="0.72" /><feFuncG type="gamma" exponent="0.72" /><feFuncB type="gamma" exponent="0.72" /></feComponentTransfer>
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="1" seed="7" />
      <feColorMatrix type="matrix" values={DITHER} result="n" />
      <feComposite in="l" in2="n" operator="arithmetic" k2="1" k3="1" k4="-1" />
      <feComponentTransfer result="grains"><feFuncR type="linear" slope="14" /><feFuncG type="linear" slope="14" /><feFuncB type="linear" slope="14" /></feComponentTransfer>
      <feComponentTransfer in="grains" result="print">{SAND}</feComponentTransfer>
      <feComponentTransfer in="l" result="tone">{SAND}</feComponentTransfer>
      <feComposite in="print" in2="tone" operator="arithmetic" k2=".7" k3=".3" />
    </>}>
      <span className="ch-pfx-rim" />
    </PhotoFx>
  );
}

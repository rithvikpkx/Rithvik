"use client";
import PhotoFx from "@/components/site/kinetic/PhotoFx";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";
// the enamel's tone map, dark to light: the petrol ground, then white enamel built up in thin coats (one table per channel)
const R = "0.01 0.03 0.10 0.42 0.82 0.97", G = "0.08 0.20 0.42 0.68 0.92 1", B = "0.08 0.20 0.42 0.67 0.91 0.99";

/** Flinqué: the portrait as a grisaille enamel miniature. Tone is rebuilt in white enamel over the petrol ground, the
 *  engine-turned rings show through it, a sunray turns across them with the lamp, and the crystal over the dial
 *  carries one soft reflection. Nothing in it animates: it only answers the lamp. */
export default function FlinquePortrait({ on }: { on: boolean }) {
  return (
    <PhotoFx on={on} look="flinque" label="grisaille enamel" filter={<>
      <feColorMatrix type="matrix" values={LUM} />
      {/* a little more contrast before the map, so the face keeps its modelling in two tones */}
      <feComponentTransfer><feFuncR type="gamma" exponent="1.15" /><feFuncG type="gamma" exponent="1.15" /><feFuncB type="gamma" exponent="1.15" /></feComponentTransfer>
      <feComponentTransfer><feFuncR type="table" tableValues={R} /><feFuncG type="table" tableValues={G} /><feFuncB type="table" tableValues={B} /></feComponentTransfer>
    </>}>
      <span className="fq-pfx-rings" />
      <span className="fq-pfx-ray" />
      <span className="fq-pfx-glass" />
    </PhotoFx>
  );
}

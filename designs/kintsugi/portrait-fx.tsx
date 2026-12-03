"use client";
import PhotoFx from "@/components/site/kinetic/PhotoFx";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";
// the glaze map, dark to light: iron oxide, deep pooled celadon, celadon, pale thin glaze (one table per channel)
const R = ".16 .24 .42 .66 .86", G = ".11 .3 .6 .79 .92", B = ".08 .26 .53 .71 .84";

/** Kintsugi: the portrait fired under celadon. Its tones are mapped through the glaze (iron in the shadows, pooled
 *  green in the mid-tones, thin pale glaze in the light) with a soft glassy bloom, crazed by the craquelure, and broken
 *  once along a diagonal that is mended in gold. The reveal opens from that crack outward. */
export default function KintsugiPortrait({ on }: { on: boolean }) {
  return (
    <PhotoFx on={on} look="kintsugi" label="celadon · mended" filter={<>
      <feColorMatrix type="matrix" values={LUM} />
      <feComponentTransfer result="map"><feFuncR type="table" tableValues={R} /><feFuncG type="table" tableValues={G} /><feFuncB type="table" tableValues={B} /></feComponentTransfer>
      {/* glaze is glass: a little of the light blooms through it */}
      <feGaussianBlur in="map" stdDeviation="3" result="soft" />
      <feComposite in="map" in2="soft" operator="arithmetic" k2=".8" k3=".3" />
    </>}>
      <span className="kt-pfx-craze" />
      <svg className="kt-pfx-mend" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id="kt-pfx-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8A6418" /><stop offset=".45" stopColor="#E3B85A" /><stop offset=".52" stopColor="#FFF0C2" /><stop offset=".6" stopColor="#C9962E" /><stop offset="1" stopColor="#7A5712" />
          </linearGradient>
        </defs>
        <path className="kt-pfx-crack" d="M18 -2L30 16L27 31L41 45L44 58L58 69L63 84L74 102" />
        <path d="M18 -2L30 16L27 31L41 45L44 58L58 69L63 84L74 102" />
        <path d="M41 45L55 41L66 47L82 42" />
      </svg>
      <span className="kt-pfx-glint" />
    </PhotoFx>
  );
}

"use client";
import PhotoFx from "@/components/site/kinetic/PhotoFx";
import "./fx.css";

const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";

/** Night Dunes: the portrait is the moon, and a click prints it the way the look draws everything: the photo's tones
 *  fall into five flat inks (ink black, two ultramarines, sand, cream), the shadow side of the disc is hatched with a
 *  pen, and an inked double rim closes it. The print spreads from where the moonlight falls. */
export default function NightDunesPortrait({ on }: { on: boolean }) {
  return (
    <PhotoFx on={on} look="nightdunes" label="moonlit · ink and cream" filter={<>
      <feColorMatrix in="SourceGraphic" type="matrix" values={LUM} />
      {/* soften first, so the flat inks follow the face's form and not its grain */}
      <feGaussianBlur stdDeviation="0.9" />
      <feComponentTransfer>
        <feFuncR type="discrete" tableValues="0.047 0.078 0.106 0.788 0.945" />
        <feFuncG type="discrete" tableValues="0.043 0.129 0.176 0.725 0.902" />
        <feFuncB type="discrete" tableValues="0.071 0.604 0.714 0.549 0.792" />
      </feComponentTransfer>
    </>}>
      <span className="nd-pfx-hatch" />
      <span className="nd-pfx-rim" />
    </PhotoFx>
  );
}

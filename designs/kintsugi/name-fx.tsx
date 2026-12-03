"use client";
import KineticName from "@/components/site/kinetic/KineticName";
import "./fx.css";

/** Kintsugi: the name is iron brushwork under the glaze (multiplied onto the piece). A letter near the pointer pools
 *  darker, its oxide bleeding a little further into the glaze, and a seam of gold runs in beneath it; adjacent letters
 *  join into one mend under the hovered word, then it all settles back (fx.css). Stoneware barely moves. */
export default function KintsugiName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="kintsugi" feel={{ attack: 6, release: 1.2, push: 0.01, drag: 0.016, radius: 1.5 }} />;
}

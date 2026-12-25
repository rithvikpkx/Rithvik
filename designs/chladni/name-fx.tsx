"use client";
import KineticName, { type Paint } from "@/components/site/kinetic/KineticName";
import "./fx.css";

/** Gives a ringing letter a fresh shiver each frame (`--jx` / `--jy`, -1 to 1); fx.css scales it by the letter's energy. */
const paint: Paint = (el, l) => {
  if (l.k < 0.02) return;
  el.style.setProperty("--jx", (Math.random() * 2 - 1).toFixed(2));
  el.style.setProperty("--jy", (Math.random() * 2 - 1).toFixed(2));
};

/** Clears the shiver once the name has fallen still. */
const rest = (_: HTMLElement, els: HTMLElement[]) => { for (const el of els) { el.style.removeProperty("--jx"); el.style.removeProperty("--jy"); } };

/** Chladni: the name rings where the pointer bows it. A letter near the pointer blurs into the two ends of its swing
 *  (ghosts along the line to the pointer), shivers by a fraction of a pixel, warms toward brass, and a little sand
 *  gathers on the line under it. Stiff, like metal: it barely moves and stops quickly. */
export default function ChladniName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="chladni" feel={{ radius: 1.4, push: 0.008, drag: 0.008, attack: 11, release: 1.7, stiff: 260, damp: 16 }} paint={paint} rest={rest} />;
}

"use client";
import KineticName, { type Paint } from "@/components/site/kinetic/KineticName";
import { bits } from "./plane";
import "./fx.css";

/** Stamps each letter's byte once, as the plane stores it (upper-case ASCII), so fx.css can print it over the letter. */
const paint: Paint = (el) => { if (!el.dataset.b) el.dataset.b = bits((el.dataset.c ?? " ").toUpperCase().charCodeAt(0)); };

/** Core Memory: a letter near the pointer is read like a word in the plane: it warms to copper as if current ran
 *  through it, swells a little as under the loupe, and its eight bits print above it. Still and plain ink at rest. */
export default function CoreMemoryName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="corememory" feel={{ radius: 1.25, push: 0.012, drag: 0.012, attack: 8, release: 2 }} paint={paint} />;
}

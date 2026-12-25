"use client";
import KineticName from "@/components/site/kinetic/KineticName";
import "./fx.css";

/** Flinqué: the name is applied polished lettering standing just off the enamel. Each letter throws its shadow away
 *  from the lamp and carries a band of reflected light; a letter near the pointer catches the lamp (the band slides
 *  across it and its shadow lengthens). Applied metal is fixed to the dial, so it barely moves (fx.css). */
export default function FlinqueName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="flinque" feel={{ radius: 1.5, push: 0.008, drag: 0.008, attack: 8, release: 1.5 }} />;
}

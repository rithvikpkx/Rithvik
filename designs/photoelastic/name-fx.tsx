"use client";
import KineticName from "@/components/site/kinetic/KineticName";
import "./fx.css";

/** Photoelastic: the name is cut from clear polycarbonate. A letter near the pointer takes load from the pointer's side:
 *  it squeezes a hair, and stress fringes bloom inside it from the contact (straw, violet, blue, green, crowding as the
 *  load rises), then it relaxes back to plain white (fx.css). Rigid plastic, so it barely moves. */
export default function PhotoelasticName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="photoelastic" feel={{ radius: 1.5, push: 0.012, drag: 0.01, attack: 8, release: 1.8 }} />;
}

"use client";
import KineticName from "@/components/site/kinetic/KineticName";
import "./fx.css";

/** Dev Board: the name is silkscreen, printed on the solder mask in thick epoxy ink. It is rigid, so a letter barely
 *  moves; under the pointer's lamp it brightens to full white, casts a short shadow away from the light, and the gold
 *  under the ink catches along its edge (fx.css). Plain ink at rest. */
export default function DevBoardName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="devboard" feel={{ radius: 1.4, push: 0.012, drag: 0.008, attack: 9, release: 2.2 }} />;
}

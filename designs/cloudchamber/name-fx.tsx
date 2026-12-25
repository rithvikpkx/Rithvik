"use client";
import KineticName from "@/components/site/kinetic/KineticName";
import "./fx.css";

/** Cloud Chamber: the name is lettered in the chamber's light. A letter near the pointer gathers vapour: it brightens to
 *  droplet white, a cold halo condenses round it and it sags a hair, as a fresh track does; then it clears (fx.css).
 *  motion.ts lets one muon fall through the name when the pointer arrives on it. */
export default function ChamberName({ first, last }: { first: string; last: string }) {
  return <KineticName first={first} last={last} look="cloudchamber" feel={{ attack: 5, release: 1.1, push: 0.018, drag: 0.02, radius: 1.4 }} />;
}

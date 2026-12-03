"use client";
// Chladni's Experience pieces: between stations, loose sand that gathers into one nodal line as the scroll passes it
// (a brass puck riding its front), and the official Purdue P as a small turned-bronze plate with sand settled in rings
// on its face. The rings scatter when the plate is moved and settle when it is still.
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** Loose grains down the gap; behind the puck they have gathered into a single line. */
function SandLine() {
  return <><i className="xp-track cx-loose" /><i className="xp-fill cx-line" /><i className="xp-head"><b className="cx-puck" /></i></>;
}

/** The P as a plate: its shadow, the turned-bronze silhouette (its highlight swings with the pointer), the engraved
 *  band, a brass face, and sand on the face, gathered in rings at rest and shaken loose while it moves. Every layer is
 *  painted through the official masks (purdue.css), so the letter's shape never changes. */
function PlateP() {
  return (
    <div className="cx-obj">
      <i className="cx-shade" />
      <i className="cx-sil" />
      <i className="cx-ring" />
      <i className="cx-face" />
      <i className="cx-shaken" />
      <i className="cx-rings" />
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: SandLine, EducationObject: PlateP };

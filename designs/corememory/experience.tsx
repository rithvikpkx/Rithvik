"use client";
// Core Memory's Experience pieces: a copper drive wire between the stations that carries current down to the scroll
// position, a ferrite core riding where the current has reached, and the official Purdue P built as a core plane:
// a frame cut to the P's silhouette, a brass band, and an ivory window (the P's face) full of cores on their wires.
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** A copper wire; current (a warm glow) runs down it with the scroll, a core threaded on it at the front. */
function DriveWire() {
  return <><i className="xp-track mx-wire" /><i className="xp-fill mx-live" /><i className="xp-head"><b className="mx-core" /></i></>;
}

/** The P as a core plane, every layer cut through the official masks (purdue.css) so the letter's shape never
 *  changes: the laminate frame, the brass band, the window of cores, the magnetised patch that follows the pointer,
 *  and the lamp's sheen across it (the cast shadow is on the group, in experience.css). */
function PlaneP() {
  return (
    <div className="mx-obj">
      <i className="mx-sil" />
      <i className="mx-band" />
      <i className="mx-face" />
      <i className="mx-glow" />
      <i className="mx-sheen" />
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: DriveWire, EducationObject: PlaneP };

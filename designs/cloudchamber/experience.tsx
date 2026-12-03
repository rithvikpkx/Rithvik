"use client";
// Cloud Chamber's Experience pieces: the path between stations is a particle's track, a beaded trail of old droplets
// that the scroll condenses into a bright fresh line with the particle at its head; and the official Purdue P as a
// felt-black plate set in the chamber floor, its face a field of condensed droplets lit by the lamp (which leans with
// the pointer), with a source's alphas fanning out behind it, every one to the same range.
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** A track: old beaded droplets along the whole length, the condensed line up to the fill, the particle leading. */
function Track() {
  return <><i className="xp-track ccx-old" /><i className="xp-fill ccx-new" /><i className="xp-head"><b className="ccx-p" /></i></>;
}

/** The P in the chamber: alphas fanning out behind, the felt silhouette, a frosted band and a droplet face, all
 *  through the official masks (purdue.css), so the letter's shape never changes. */
function ChamberP() {
  return (
    <div className="ccx-obj">
      <i className="ccx-rays" />
      <i className="ccx-sil" />
      <i className="ccx-ring" />
      <i className="ccx-face" />
      <i className="ccx-spec" />
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: Track, EducationObject: ChamberP };

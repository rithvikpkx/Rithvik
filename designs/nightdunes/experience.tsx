"use client";
// Night Dunes' Experience pieces: the walker's footprints between the stations, pressed into the sand as you scroll,
// with a four-point star riding the front; and the official Purdue P as a sign cut from black board with its gold
// face, standing on a dune crest against the full moon. The moon and the P's long shadow follow the pointer.
import type { Skin } from "@/lib/designs/skin";
import { crest } from "./dunes";
import "./experience.css";

const DUNE = crest(11);

/** Footprints down the trail: faint ahead, cream once the scroll has walked them, a star at the front. */
function Footprints() {
  return <><i className="xp-track nx-steps" /><i className="xp-fill nx-steps nx-steps-on" /><i className="xp-head"><b className="nx-star" /></i></>;
}

/** The P against the moon: the moon disc with its inked rim and pen-hatched limb, the P's shadow thrown along the
 *  dune, the P itself through the official masks (purdue.css: black board, black band, gold face) so its shape never
 *  changes, and the crest it stands on. */
function MoonP() {
  return (
    <div className="nx-obj">
      <i className="nx-moon"><b /></i>
      <i className="nx-tw nx-tw-a" /><i className="nx-tw nx-tw-b" /><i className="nx-tw nx-tw-c" />
      <svg className="nx-dune" viewBox="0 0 240 64" preserveAspectRatio="none" focusable="false">
        <path className="nx-dune-fill" d={`${DUNE.ridge}L240 220L0 220Z`} />
        <path className="nx-dune-line" d={DUNE.ridge} />
        <path className="nx-dune-pen" d={DUNE.slip + DUNE.hatch} />
      </svg>
      <i className="nx-shadow" />
      {/* the board sits in a wrapper so its cream edge (drop-shadows) is drawn outside the mask, not cut by it */}
      <span className="nx-p"><i className="nx-board"><b /></i><i className="nx-face" /><i className="nx-glint" /></span>
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: Footprints, EducationObject: MoonP };

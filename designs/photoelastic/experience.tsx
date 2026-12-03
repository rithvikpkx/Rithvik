"use client";
// Photoelastic's Experience pieces: a steel groove between the stations with a fringe strip lighting down it as you
// scroll, and the official Purdue P cut from clear acrylic, clamped between two jaws in the polariscope: its face
// glows with fringes around the contact, which follows the pointer, and a press squeezes the jaws in.
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** A dark steel groove; the strip of fringe orders fills it with the scroll, a small bright contact riding the front. */
function Strip() {
  return <><i className="xp-track px-groove" /><i className="xp-fill px-beam" /><i className="xp-head"><b className="px-contact" /></i></>;
}

/** The P in acrylic, between two steel jaws: a smoked body, a polished clear edge and a face full of fringes, all
 *  through the official masks (purdue.css), so the letter's shape never changes. */
function AcrylicP() {
  return (
    <div className="px-obj">
      <i className="px-glow" />
      <i className="px-sil" />
      <i className="px-ring" />
      <i className="px-face" />
      <i className="px-spec" />
      <i className="px-jaw px-jaw-t" /><i className="px-jaw px-jaw-b" />
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: Strip, EducationObject: AcrylicP };

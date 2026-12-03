"use client";
// White Relief's Experience pieces: a channel cut into the plaster between the stations, which fills with cobalt glaze
// down to the scroll position (a glazed bead riding the front), and the official Purdue P carved in plaster: a raised
// face over a sunk band, bevelled by the gallery lamp, casting its shadow on the wall; where the pointer rests on it,
// old-gold glaze spreads into the face.
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** A carved channel; the glaze runs down it with the scroll, a bead of it at the front. */
function Channel() {
  return <><i className="xp-track wx-groove" /><i className="xp-fill wx-glaze" /><i className="xp-head"><b className="wx-bead" /></i></>;
}

/** The P in plaster, every layer cut through the official masks (purdue.css) so the letter's shape never changes:
 *  the body, the sunk band, the face's shadow and lit bevel, the face, the gold glaze and the lamp's sheen. */
function PlasterP() {
  return (
    <div className="wx-obj">
      <i className="wx-sil" />
      <i className="wx-ring" />
      <i className="wx-lo" />
      <i className="wx-hi" />
      <i className="wx-face" />
      <i className="wx-gild" />
      <i className="wx-sheen" />
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: Channel, EducationObject: PlasterP };

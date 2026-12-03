"use client";
// Dev Board's Experience pieces: a differential pair of copper traces between the stations that carries signal down
// to the scroll position (a bright packet riding its front), and the official Purdue P on a chip: a gull-wing
// package with gold leads on all four sides, the P inlaid on its lid in its own colours (black, steel, gold).
import type { Content } from "@/lib/content/types";
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** Two parallel copper traces; signal (mint) fills them with the scroll, a packet at the front. */
function Pair() {
  return <><i className="xp-track dx-pair" /><i className="xp-fill dx-live" /><i className="xp-head"><b className="dx-packet" /></i></>;
}

/** The P on a chip. Every layer of the P is cut through the official masks (purdue.css), so the letter's shape never
 *  changes: a black silhouette, the band in laser-etched steel, the face in plated gold that catches the pointer's
 *  lamp. The school's name is etched along the lid's foot. */
function ChipP({ education }: { education: Content["education"] }) {
  return (
    <div className="dx-obj">
      <i className="dx-leads dx-leads-x" /><i className="dx-leads dx-leads-y" />
      <div className="dx-lid">
        <i className="dx-p1" />
        <i className="dx-p dx-sil" /><i className="dx-p dx-ring" /><i className="dx-p dx-face" /><i className="dx-p dx-glint" />
        <span className="dx-etch">{education.school}</span>
        <i className="dx-sheen" />
      </div>
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: Pair, EducationObject: ChipP };

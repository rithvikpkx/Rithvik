"use client";
// Departures' Experience pieces: between the stations, a column of timetable flaps (dark until the scroll reaches
// them, then lit amber row by row, an indicator riding the front), and the official Purdue P set as a panel of flap
// tiles, one per sample of the true mark (mosaic.ts), its rows dealing in as the section arrives.
import type { CSSProperties } from "react";
import type { Skin } from "@/lib/designs/skin";
import { COLS, ROWS, mosaic } from "./mosaic";
import "./experience.css";

const P_ROWS = mosaic();

/** A column of small flap rows; the lit copy is clipped to the scroll (`--fill`), an amber indicator at its front. */
function Rows() {
  return <><i className="xp-track dp-rows" /><i className="xp-fill dp-rows dp-rows-on" /><i className="xp-head"><b className="dp-ind" /></i></>;
}

/** One layer's card face: a tile-sized pattern, lighter top half, darker bottom half, the hinge between them. */
function Card({ id, top, bot }: { id: string; top: string; bot: string }) {
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width="1" height="1">
      <rect width="1" height=".5" fill={top} /><rect y=".5" width="1" height=".5" fill={bot} />
      <rect y=".475" width="1" height=".05" fill="#050506" opacity=".85" />
    </pattern>
  );
}

/** The P as a flap panel: a dark housing, then the outline, ring and face tiles (each in its own colour, cut from
 *  the official mark), one row per strip so the rows can flip in; the hall lamp's reflection follows the pointer
 *  across the plate (`--dp-pa` is the plate's aspect, so the reflection sits exactly on it). */
function FlapP() {
  return (
    <div className="dp-p" style={{ "--dp-pa": ((ROWS + 2) / (COLS + 2)).toFixed(4) } as CSSProperties}>
      <svg className="dp-p-svg" viewBox={`-1 -1 ${COLS + 2} ${ROWS + 2}`} focusable="false" aria-hidden="true">
        <defs>
          <Card id="dp-pc-o" top="#2A2A2E" bot="#1D1D21" />
          <Card id="dp-pc-r" top="#B4ADA4" bot="#958D84" />
          <Card id="dp-pc-f" top="#E3CD9C" bot="#C9AE77" />
        </defs>
        <rect className="dp-p-house" x="-1" y="-1" width={COLS + 2} height={ROWS + 2} rx=".8" />
        {P_ROWS.map((r, j) => (
          <g key={j} className="dp-p-row" style={{ "--r": j } as CSSProperties}>
            {r.o && <path d={r.o} fill="url(#dp-pc-o)" />}
            {r.r && <path d={r.r} fill="url(#dp-pc-r)" />}
            {r.f && <path d={r.f} fill="url(#dp-pc-f)" />}
          </g>
        ))}
      </svg>
      <i className="dp-p-glint" />
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: Rows, EducationObject: FlapP };

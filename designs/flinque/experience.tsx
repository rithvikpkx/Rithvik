"use client";
// Flinqué's Experience pieces: a printed minute track between the stations that a lume marker runs down with the
// scroll, and the watch turned over: a steel caseback with the school engraved round its rim and the official Purdue P
// set in gilt on an engine-turned enamel medallion.
import type { Content } from "@/lib/content/types";
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** A railway minute track (two rails, a rung per minute, every fifth heavier): printed faint, then silver where the
 *  scroll has passed, with the lume marker riding the front. */
function MinuteTrack() {
  return <><i className="xp-track fx-rail" /><i className="xp-fill fx-rail fx-rail-on" /><i className="xp-head"><b className="fx-mark" /></i></>;
}

// six tool notches round the caseback, one every 60 degrees
const NOTCHES = [0, 60, 120, 180, 240, 300];

/** The caseback: a polished steel ring whose reflections turn with the pointer, tool notches, the school and degree
 *  engraved round the rim, and a sunk medallion of engine-turned enamel carrying the P through the official masks
 *  (purdue.css), so the letter's shape never changes. Its resting state is the calm still. */
function Caseback({ education: e }: { education: Content["education"] }) {
  const rim = `${e.school} · ${e.degree} · `.toUpperCase();
  return (
    <div className="fx-case">
      <i className="fx-case-steel" />
      <svg className="fx-case-rim" viewBox="0 0 200 200" focusable="false">
        <defs><path id="fx-case-arc" d="M100 100 m-76 0 a76 76 0 1 1 152 0 a76 76 0 1 1 -152 0" /></defs>
        {NOTCHES.map((a) => <rect key={a} x="96" y="3.4" width="8" height="5.2" rx="1" transform={`rotate(${a} 100 100)`} />)}
        <text><textPath href="#fx-case-arc" textLength="470" lengthAdjust="spacingAndGlyphs">{rim}</textPath></text>
      </svg>
      <i className="fx-case-well" />
      <div className="fx-case-p"><i className="fx-p-cut" /><i className="fx-p-band" /><i className="fx-p-face" /><i className="fx-p-spec" /></div>
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: MinuteTrack, EducationObject: Caseback };

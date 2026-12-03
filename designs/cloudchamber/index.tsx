"use client";
// Cloud Chamber: a diffusion cloud chamber seen from above, lit by one raking lamp. A skin on the shared layout
// (designs/PORTING.md). The hero is the chamber (the shader, hosted in the hero only so it stops once the hero scrolls
// away): tracks condense out of the vapour, bead and fade; the portrait is the alpha source, the pointer a magnet whose
// electrons spiral round it, a tap fires a burst or a pair. Below, each section opens on a single muon track; the
// Experience path is a track the particle draws with the scroll; Contact is a chamber window whose cloud fires a pair
// on a press. html.lite / reduced motion: one fixed, composed exposure.
import { useRef, type CSSProperties, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import type { SectionId, Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { spiralPath } from "./chamber";
import { useChamberMotion } from "./motion";
import { XP } from "./experience";
import ChamberName from "./name-fx";
import ChamberPortrait from "./portrait-fx";
import "./cloudchamber.css";

// an electron and a positron from one point: the same spiral, mirrored, each leaving 12 degrees off the gamma's line
const PAIR = spiralPath(26, 46, 6, 0.22, 56);
// the Contact window's resident tracks (SVG units in a 600 x 300 frame): a muon with a knock-on delta, and one curl
const DELTA = spiralPath(10, 22, 3, 0.24, 36);
const CURL = spiralPath(70, 60, 8, 0.18, 64);

/** Section ornament: one cosmic muon across the column, condensing as the section scrolls in, then beading. */
function Muon({ index }: { id: SectionId; index: number }) {
  return <div className="cc-trk" aria-hidden="true" style={{ "--i": index } as CSSProperties}><i /></div>;
}

/** Contact frame: a chamber window. A couple of resident tracks sit in the vapour; pressing a contact button fires an
 *  electron-positron pair from it (motion.ts places and replays `.cc-pair`). */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="cc-win">
      <svg className="cc-win-trk" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <path d="M410 -10 L338 310" />
        <path d={DELTA} transform="translate(376 140) rotate(-118)" />
        <path d={CURL} transform="translate(560 300) rotate(-38)" />
      </svg>
      <span className="cc-pair" aria-hidden="true">
        <svg viewBox="-84 -92 168 104" focusable="false" overflow="visible">
          <path d={PAIR} pathLength={1} transform="rotate(-12)" />
          <path d={PAIR} pathLength={1} transform="rotate(12) scale(-1 1)" />
        </svg>
      </span>
      {children}
    </div>
  );
}

export const SKIN: Skin = {
  id: "cloudchamber",
  ...XP,
  rootClass: "cc",
  labels: { experience: "Runs", work: "Events", about: "Readout", play: "Field", contact: "Signal" },
  sectionClass: (id) => `ly-sec ly-wrap cc-sec cc-sec-${id}`,
  titleClass: "cc-h2",
  SectionOrnament: Muon,
  NameFx: ChamberName,
  PortraitFx: ChamberPortrait,
  ContactFrame,
  contactLead: "Leave a track",
  projectArt: { palette: ["var(--cc-felt, #0C1016)", "var(--cc-drop, #F4F8FC)", "var(--cc-ice, #A9CBEA)", "var(--cc-amber, #F2B36B)"], params: { hole: 0.34, stroke: 0.75, density: 1.1 } },
};

/** The whole Cloud Chamber site: the shared layout with the chamber in the hero. */
export default function CloudChamber({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useChamberMotion(root);
  const hero = (
    <div className="cc-world" aria-hidden="true">
      <div className="cc-gl" id="cc-gl" />
      <i className="cc-glass" />
      <span className="cc-tag" />
      <span className="cc-scale"><i /><span>1 cm</span></span>
      <span className="cc-hint"><span className="cc-hint-fine">move to bend · tap to fire</span><span className="cc-hint-touch">tap to fire</span></span>
    </div>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero}>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

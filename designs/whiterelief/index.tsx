"use client";
// White Relief: the site carved in white plaster under one gallery lamp. A skin on the shared layout
// (designs/PORTING.md). The hero is a carved panel (the shader, hosted in the hero and drawn on demand): a moulded
// frame, a laurel wreath round the portrait's medallion, garlands in the corners, all lit by the pointer as the lamp
// and throwing real shadows; a press drops the lamp to grazing. The name is wet plaster that smears under the pointer
// and heals (Liquid Smear); the portrait's click turns it into a plaster cast with a drop of colour glaze that follows
// the pointer (Liquid Reveal). Below the hero the wall carries on in CSS: every section opens on a carved moulding with
// a rosette, cards are raised plaster plaques, and colour only ever arrives as glaze, the way it does on a della Robbia
// roundel: the Work disc is plaster until a project is chosen and its colour floods out from the hub. html.lite /
// reduced motion: the lamp at rest, one still frame, nothing moving.
import { useRef, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import type { Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { useWhiteReliefMotion } from "./motion";
import { XP } from "./experience";
import WhiteReliefName from "./name-fx";
import WhiteReliefPortrait from "./portrait-fx";
import "./whiterelief.css";

/** Section ornament: a carved moulding across the column, a rosette boss where it starts. */
function Moulding() {
  return <div className="wr-orn" aria-hidden="true"><i className="wr-boss" /><i className="wr-bead" /></div>;
}

/** Contact frame: a plaster panel in a bead-and-reel moulding, a glazed rosette at each corner, the field sunk. */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="wr-panel">
      <i className="wr-corner" aria-hidden="true" /><i className="wr-corner" aria-hidden="true" /><i className="wr-corner" aria-hidden="true" /><i className="wr-corner" aria-hidden="true" />
      <div className="wr-field">{children}</div>
    </div>
  );
}

export const SKIN: Skin = {
  id: "whiterelief",
  ...XP,
  rootClass: "wr",
  labels: { experience: "Commissions", work: "Reliefs", about: "Studio", play: "Workshop", questions: "Inscriptions" },
  sectionClass: (id) => `ly-sec ly-wrap wr-sec wr-sec-${id}`,
  titleClass: "wr-h2",
  SectionOrnament: Moulding,
  NameFx: WhiteReliefName,
  PortraitFx: WhiteReliefPortrait,
  ContactFrame,
  contactLead: "Leave an impression",
  // della Robbia glaze: a cobalt ground, white glaze, leaf green and lemon. The disc shows these only as a facet's
  // colour floods in; at rest it is plaster (whiterelief.css)
  projectArt: { palette: ["#2B4A9B", "#F6F3EE", "#E8C547", "#5E8C3A"], params: { hole: 0.3, rest: 3, lift: 16, stroke: 0.9 } },
};

/** The whole White Relief site: the shared layout on plaster, with the carved panel (shader host) in the hero. */
export default function WhiteRelief({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useWhiteReliefMotion(root);
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={<div className="wr-relief" id="wr-relief" aria-hidden="true" />}>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

"use client";
// Departures: the site as a station hall's split-flap board. A skin on the shared layout (designs/PORTING.md). The hero
// is the board itself (the shader, hosted in the hero and drawn on demand): blank flap cards under a warm hall lamp
// that follows the pointer, flaps falling where the pointer brushes or presses. The name is the big flap module and
// deals itself in; every section title is a flap row with its platform number; projects are departures in amber and
// orange. Scrolling on tears the board open (Rift) onto the first section; the portrait boots up as an LED dot matrix
// on a click. html.lite / reduced motion: one still board, the words in place, no tear.
import { useRef, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import type { SectionId, Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { Letters } from "@/components/site/kinetic/KineticName";
import { META } from "./meta";
import { platform } from "./flaps";
import { useDeparturesMotion } from "./motion";
import { XP } from "./experience";
import DeparturesName from "./name-fx";
import DeparturesPortrait from "./portrait-fx";
import "./departures.css";

/** Section ornament: the board's rail, three indicator lamps (the first lit) and a hairline. */
function Rail() {
  return <div className="dp-rail" aria-hidden="true"><i /><i /><i /></div>;
}

/** A section title as a flap row: the platform number in amber, a blank card, then the word (motion.ts deals it in
 *  when it comes into view). The heading's accessible name is the plain word. */
function Title({ index, label, hid }: { id: SectionId; index: number; label: string; hid: string }) {
  return (
    <div className="dp-ttl">
      <h2 className="ly-title dp-h2" id={hid}>
        <span className="sr-only">{label}</span>
        <span className="dp-flap dp-ttl-row" aria-hidden="true">
          <span className="dp-plat"><Letters text={platform(index + 1)} /></span>
          <span className="dp-word"><Letters text={label} from={2} /></span>
        </span>
      </h2>
    </div>
  );
}

/** Contact frame: a ticket. The shared copy and buttons on its face, a perforated stub with the platform number. */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="dp-ticket">
      <div className="dp-ticket-in">{children}</div>
      <div className="dp-stub" aria-hidden="true"><span>Platform</span><b>{platform(6)}</b><span>One way</span></div>
    </div>
  );
}

export const SKIN: Skin = {
  id: "departures",
  ...XP,
  rootClass: "dp",
  labels: { experience: "Arrivals", work: "Departures", about: "Concourse", play: "Arcade", questions: "Enquiries" },
  sectionClass: (id) => `ly-sec ly-wrap dp-sec dp-sec-${id}`,
  Title,
  SectionOrnament: Rail,
  NameFx: DeparturesName,
  PortraitFx: DeparturesPortrait,
  ContactFrame,
  contactLead: "Next departure: your inbox",
  // the board's housing, the flap ink, the amber of the times, the orange of the Rift's burning edge
  projectArt: { palette: ["#0E0F12", "#F2EFE6", "#FFC533", "#FF6A1A"], params: { hole: 0.3, rest: 2, lift: 12, stroke: 0.9 } },
};

/** The whole Departures site: the shared layout with the flap board in the hero and the Rift's layers over it. */
export default function Departures({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useDeparturesMotion(root);
  const hero = (
    <div className="dp-hero" aria-hidden="true">
      <div className="dp-world" id="dp-world" />
      <div className="dp-plate"><span className="dp-plate-k">Departures</span><span className="dp-hint" /></div>
      <i className="dp-rift-grid" />
      <i className="dp-rift-glow" />
      <i className="dp-rift-edge" />
    </div>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero}>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

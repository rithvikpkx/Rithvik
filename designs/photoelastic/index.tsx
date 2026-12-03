"use client";
// Photoelastic: the site under crossed polarisers. A skin on the shared layout (designs/PORTING.md). The hero is the
// polariscope (the shader, hosted in the hero): a clear disc with the portrait at its centre, squeezed between steel
// jaws and glowing with stress fringes; the pointer turns the jaws, a press loads the disc. One strip of fringe
// orders, computed from the same optics as the shader (optics.ts), is the look's only colour: the nav underline,
// each section's rule and calibration scale, the project-art palette. Sections arrive through a lenticular sheet
// (lenticular.ts) while the page moves, and lie flat and clean at rest. html.lite: one still frame, nothing moving.
import { useRef, type CSSProperties, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import { SECTIONS, type SectionId, type Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { contactStops, hex, iso, orderFor, ramp } from "./optics";
import { usePhotoelasticMotion } from "./motion";
import { useLenticular } from "./lenticular";
import { XP } from "./experience";
import PhotoelasticName from "./name-fx";
import PhotoelasticPortrait from "./portrait-fx";
import "./photoelastic.css";

// the fringe-order strip and the contact-point field as root tokens, computed once from the shader's own optics
const TOKENS = `:root[data-design="photoelastic"]{--pe-ramp:${ramp()};--pe-ramp-v:${ramp("180deg")};--pe-contact:${contactStops()}}`;
const TICKS = [0, 1, 2, 3, 4];

/** Section ornament: the calibration strip as the section's rule (orders 0 to 4, ticked, with this section's reading
 *  marked), and the lenticular sheet's ridge and glare layers, shown only while lenticular.ts has the section moving. */
function Rule({ index }: { id: SectionId; index: number }) {
  const n = orderFor(index, SECTIONS.length);
  return (
    <>
      <i className="pe-lens" aria-hidden="true"><i className="pe-ridges" /><i className="pe-glare" /></i>
      <div className="pe-rule" aria-hidden="true" style={{ "--n": n / 4 } as CSSProperties}>
        <i className="pe-strip"><b /></i>
        <span className="pe-ticks">{TICKS.map((t) => <span key={t}>{t}</span>)}</span>
      </div>
    </>
  );
}

/** A section title: the fringe order this section reads, then the wide display title. */
function Title({ index, label, hid }: { id: SectionId; index: number; label: string; hid: string }) {
  return (
    <div className="pe-ttl">
      <span className="pe-ord" aria-hidden="true">N {orderFor(index, SECTIONS.length).toFixed(1)}</span>
      <h2 className="ly-title pe-h2" id={hid}>{label}</h2>
    </div>
  );
}

/** Contact frame: a specimen holder. The shared copy sits between two steel jaws, with a fringe strip along its foot. */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="pe-holder">
      <i className="pe-holder-jaw" aria-hidden="true" /><i className="pe-holder-jaw" aria-hidden="true" />
      <div className="pe-holder-in">{children}</div>
      <i className="pe-holder-foot" aria-hidden="true" />
    </div>
  );
}

export const SKIN: Skin = {
  id: "photoelastic",
  ...XP,
  rootClass: "pe",
  labels: { experience: "History", work: "Specimens", about: "Bench", play: "Lab", questions: "Readings" },
  sectionClass: (id) => `ly-sec ly-wrap pe-sec pe-sec-${id}`,
  Title,
  SectionOrnament: Rule,
  NameFx: PhotoelasticName,
  PortraitFx: PhotoelasticPortrait,
  ContactFrame,
  contactLead: "Crossed polars, clear signal",
  // the field, a first-order straw, a second-order magenta, a second-order blue: all read straight off the strip
  projectArt: { palette: ["#07080B", hex(iso(0.6)), hex(iso(1.9)), hex(iso(2.2))], params: { hole: 0.34, stroke: 0.85 } },
};

/** The whole Photoelastic site: the shared layout with the polariscope in the hero and the lenticular sections. */
export default function Photoelastic({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  usePhotoelasticMotion(root);
  useLenticular(root);
  const hero = (
    <div className="pe-hero" aria-hidden="true">
      <div className="pe-field" id="pe-field" />
      <i className="pe-fb" />
      <div className="pe-cal">
        <i className="pe-strip"><b className="pe-cal-i" /></i>
        <span className="pe-ticks">{TICKS.map((t) => <span key={t}>{t}</span>)}</span>
        <span className="pe-cal-r" />
        <span className="pe-hint" />
      </div>
    </div>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero}>
      <style dangerouslySetInnerHTML={{ __html: TOKENS }} />
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

"use client";
// Flinqué: the site as a watch dial. A skin on the shared layout (designs/PORTING.md). The hero is the dial itself
// (the shader, hosted in the hero only and drawn on demand): engine-turned metal under petrol enamel, lit by the
// pointer as the lamp, re-cut with another cam on a press. The portrait sits in the plain-cut sub-dial inside a printed
// seconds track whose marker ticks on the real second; the name is applied polished lettering. Below the hero the dial
// furniture carries on in CSS: sections open on a minute track with an applied Roman numeral, cards are enamel
// cartouches, Contact is a screwed plaque. html.lite / reduced motion: one still dial, the lamp hanging at rest.
import { useRef, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import type { SectionId, Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { CAMS, roman, ticks } from "./dial";
import { useFlinqueMotion } from "./motion";
import { XP } from "./experience";
import FlinqueName from "./name-fx";
import FlinquePortrait from "./portrait-fx";
import "./flinque.css";

const TICKS = ticks();

/** Section ornament: a printed minute track across the column, the lume marker at its start. */
function Track() {
  return <i className="fq-track" aria-hidden="true" />;
}

/** A section title set like an hour index: the applied Roman numeral, then the lettering. */
function Title({ index, label, hid }: { id: SectionId; index: number; label: string; hid: string }) {
  return (
    <div className="fq-ttl">
      <span className="fq-num" aria-hidden="true">{roman(index + 1)}</span>
      <h2 className="ly-title fq-h2" id={hid}>{label}</h2>
    </div>
  );
}

/** Contact frame: an enamel plaque over an engine-turned ground, held by four screws. */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="fq-plaque">
      <i className="fq-screw" aria-hidden="true" /><i className="fq-screw" aria-hidden="true" /><i className="fq-screw" aria-hidden="true" /><i className="fq-screw" aria-hidden="true" />
      {children}
    </div>
  );
}

export const SKIN: Skin = {
  id: "flinque",
  ...XP,
  rootClass: "fq",
  labels: { experience: "Provenance", work: "Calibres", play: "Atelier", questions: "Papers" },
  sectionClass: (id) => `ly-sec ly-wrap fq-sec fq-sec-${id}`,
  Title,
  SectionOrnament: Track,
  NameFx: FlinqueName,
  PortraitFx: FlinquePortrait,
  ContactFrame,
  contactLead: "Set a time",
  projectArt: { palette: ["var(--fq-deep, #082724)", "var(--fq-silver, #EAF3F0)", "var(--fq-lume, #FFB347)", "var(--fq-teal, #4FB3A5)"], params: { hole: 0.32, rest: 2, lift: 14, stroke: 0.9 } },
};

/** The whole Flinqué site: the shared layout on an enamel ground, with the dial in the hero and the seconds track
 *  around the portrait. */
export default function Flinque({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useFlinqueMotion(root);
  const hero = (
    <>
      <div className="fq-dial" id="fq-dial" aria-hidden="true" />
      {/* dial print at six o'clock: which cam the rosette is cut with (motion.ts keeps the number current) */}
      <p className="fq-print" aria-hidden="true">Cam <b className="fq-print-n">{CAMS[0][0]}</b> · press the dial to re-cut</p>
    </>
  );
  const sub = (
    <div className="fq-sub" aria-hidden="true">
      <svg viewBox="-50 -50 100 100" focusable="false">
        {TICKS.map((t, i) => <line key={i} className={t.major ? "fq-tick fq-tick-5" : "fq-tick"} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />)}
      </svg>
      <i className="fq-hand" />
    </div>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero} portraitBackdrop={sub}>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

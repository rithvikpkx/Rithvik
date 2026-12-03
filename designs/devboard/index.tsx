"use client";
// Dev Board: the whole site laid out on a matte-black circuit board. A skin on the shared layout (designs/PORTING.md).
// The board is the shader (fixed, full screen, travelling with the page, drawn on demand): the pointer is a lamp and
// a lens over its routing grid, and every click sends a soft ring across it. The hero is the populated corner of the
// board: the name is silkscreen, the nav links are gold test pads with LEDs, the portrait is the chip, and copper
// routes (one SVG, laid out for the real hero by motion.ts) carry light pulses between them. Between the hero and
// the first section the page pins for the Dolly: the scroll flies a camera down onto the RK chip, past a few facts
// hanging at different depths. Sections are footprints on the board: a routed trace for a rule, a silkscreen
// designator beside each title. html.lite / reduced motion: one still, the Dolly laid out flat.
import { useRef, useState, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import { SECTIONS, type SectionId, type Skin } from "@/lib/designs/skin";
import type { UniformValue } from "@/lib/shader/runtime";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { useSite } from "@/components/site/SiteProvider";
import { META } from "./meta";
import { FACT_Z } from "./depth";
import { useDevBoardMotion } from "./motion";
import { XP } from "./experience";
import DevBoardName from "./name-fx";
import DevBoardPortrait from "./portrait-fx";
import "./devboard.css";

const STRAYS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The Dolly's passage, drawn once before the first section: a pinned stage holding the RK chip at the far end and
 *  a few facts from the site's own content at different depths (motion.ts and dolly.ts move them with the scroll).
 *  Decorative: every fact is also on the page proper, so the whole passage is hidden from assistive tech. */
function Passage() {
  const { content: c } = useSite();
  const lead: [string, string][] = c.now.researching ? [[c.now.researching, "researching now"]] : [];
  const facts = [...lead, ...c.numbers].slice(0, FACT_Z.length);
  return (
    <div className="db-dolly" aria-hidden="true">
      <div className="db-dolly-stage">
        <div className="db-chip">
          <i className="db-chip-run db-chip-run-x" /><i className="db-chip-run db-chip-run-y" />
          <i className="db-chip-pins db-chip-pins-x" /><i className="db-chip-pins db-chip-pins-y" />
          <div className="db-chip-lid"><i className="db-chip-p1" /><b>RK</b><span>{c.name}</span></div>
        </div>
        {STRAYS.map((i) => <i key={i} className="db-mote" />)}
        <div className="db-facts">
          {facts.map(([v, k], i) => <p key={i} className="db-fact"><b>{v}</b><span>{k}</span></p>)}
        </div>
        <i className="db-dolly-lid" />
      </div>
    </div>
  );
}

/** Section ornament: a routed trace for a rule (a via, a run, a 45 degree jog, a resistor, a via). The first section
 *  is also where the Dolly's passage sits, between the hero and its title. */
function Rule({ index }: { id: SectionId; index: number }) {
  return (
    <>
      {index === 0 && <Passage />}
      <div className="db-rule" aria-hidden="true"><i className="db-via" /><i className="db-run" /><i className="db-jog" /><i className="db-run db-run-b" /><i className="db-smd" /><i className="db-via db-via-b" /></div>
    </>
  );
}

/** A section title: its silkscreen reference designator (J1, J2, ...), then the title in silkscreen white. */
function Title({ index, label, hid }: { id: SectionId; index: number; label: string; hid: string }) {
  return (
    <div className="db-ttl">
      <span className="db-ref" aria-hidden="true">J{index + 1}</span>
      <h2 className="ly-title db-h2" id={hid}>{label}</h2>
    </div>
  );
}

/** Contact frame: a connector footprint. A silkscreen outline with a plated mounting hole in each corner and a row
 *  of gold edge fingers along its foot; the shared copy and the contact pads sit inside it. */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="db-conn">
      <i className="db-hole" aria-hidden="true" /><i className="db-hole" aria-hidden="true" /><i className="db-hole" aria-hidden="true" /><i className="db-hole" aria-hidden="true" />
      <div className="db-conn-in">{children}</div>
      <i className="db-fingers" aria-hidden="true" />
    </div>
  );
}

export const SKIN: Skin = {
  id: "devboard",
  ...XP,
  rootClass: "db",
  labels: { experience: "Traces", work: "Modules", about: "Datasheet", play: "Bench", questions: "Probes" },
  sectionClass: (id) => `ly-sec ly-wrap db-sec db-sec-${id}${id === SECTIONS[0] ? " db-sec-first" : ""}`,
  Title,
  SectionOrnament: Rule,
  NameFx: DevBoardName,
  PortraitFx: DevBoardPortrait,
  ContactFrame,
  contactLead: "Probe any pad",
  // solder mask, silkscreen, gold, the mint of a lit LED
  projectArt: { palette: ["#0C0F0E", "#F2F4EE", "#F0CF6E", "#7DF0C0"], params: { hole: 0.34, stroke: 0.9 } },
};

/** The lamp's resting place and the board's first scroll offset, so the first frame is already lit (a deep link may
 *  land mid-page); motion.ts takes over from there. */
function firstFrame(): Record<string, UniformValue> {
  if (typeof window === "undefined") return { u_lamp: [420, 200], u_lens: 0.5 };
  return { u_lamp: [innerWidth * 0.3, innerHeight * 0.22], u_lens: matchMedia("(hover: hover) and (pointer: fine)").matches ? 0.5 : 0, u_sy: scrollY };
}

/** The whole Dev Board site: the shared layout on the board, with the hero's routes and its corner parts (a test
 *  point, the power LED and a reset button that replays the power-up). */
export default function DevBoard({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useDevBoardMotion(root);
  const [uniforms] = useState(firstFrame);
  const hero = (
    <div className="db-hero">
      <svg className="db-board" aria-hidden="true" focusable="false" />
      <div className="db-parts">
        <i className="db-tp" aria-hidden="true" />
        <i className="db-led" aria-hidden="true" />
        <button type="button" className="db-rst" aria-label="Reset the board: replays its power-up lights"><i aria-hidden="true" /></button>
      </div>
    </div>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero}>
      <ShaderCanvas spec={META.shader} dark={META.dark} uniforms={uniforms} />
    </SiteLayout>
  );
}

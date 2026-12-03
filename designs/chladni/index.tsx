"use client";
// Chladni: a bowed bronze plate, and the sand that finds its silence. A skin on the shared layout (designs/PORTING.md).
// The hero's object is the plate itself, clamped at its centre by the portrait (the bolt): the shader (hosted in the
// plate, so the canvas is no bigger than it) settles sand onto the nodal lines of one eigenmode; sliding the pointer
// across the hero tunes the mode, holding it down bows the plate. Each section below carries the next mode up the
// scale as a small figure and its pitch in Hz, and Contact is the same sand in a tray, raked (garden.tsx).
// html.lite / reduced motion: the figure already settled, nothing hopping, the garden combed with one stroke in it.
import { useRef, useState, useSyncExternalStore } from "react";
import type { DesignProps } from "@/lib/designs/types";
import { SECTIONS, type SectionId, type Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { MODES, START, nodalDots, readout } from "./modes";
import { useChladniMotion } from "./motion";
import { XP } from "./experience";
import ChladniName from "./name-fx";
import ChladniPortrait from "./portrait-fx";
import Garden from "./garden";
import "./chladni.css";

// one figure per section, lowest pitch first: the plate sings its way up as the page goes down
const FIGS = SECTIONS.map((_, i) => nodalDots(MODES[i % MODES.length]));

/** Section ornament: the section's own plate (its mode's figure in sand), its pitch, and a hairline across the column. */
function Plate({ index }: { id: SectionId; index: number }) {
  return (
    <div className="ch-orn" aria-hidden="true">
      <svg className="ch-fig" viewBox="-6 -6 112 112" focusable="false"><path d={FIGS[index % FIGS.length]} /></svg>
      <span className="ch-orn-v">{readout(MODES[index % MODES.length])}</span>
      <i className="ch-orn-rule" />
    </div>
  );
}

/** Watches for `html.no-gl` (set by the shader runtime when WebGL is missing). */
const subscribeNoGl = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
};
/** True once the runtime has found no WebGL. */
const noGl = () => document.documentElement.classList.contains("no-gl");

export const SKIN: Skin = {
  id: "chladni",
  ...XP,
  rootClass: "ch",
  labels: { work: "Figures", experience: "Harmonics", about: "Timbre", play: "Bench", questions: "Soundings" },
  sectionClass: () => "ly-sec ly-wrap ch-sec",
  titleClass: "ch-h2",
  SectionOrnament: Plate,
  NameFx: ChladniName,
  PortraitFx: ChladniPortrait,
  ContactFrame: Garden,
  contactLead: "Rake a path to a stone",
  projectArt: { palette: ["var(--ch-plate2, #231D17)", "var(--ch-sand, #ECE0C4)", "var(--ch-gold, #E4C68E)", "var(--ch-bronze, #8C6B3F)"], params: { hole: 0.3, stroke: 0.9 } },
};

/** The whole Chladni site: the shared layout on a dark bench, the plate behind the portrait. */
export default function Chladni({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useChladniMotion(root);
  // the plate before motion.ts takes over: the start mode, sand not yet thrown (a calm visitor's is settled at once)
  const [uniforms] = useState(() => ({ u_mode: [...MODES[START]] as [number, number, number], u_prev: [0, 0, 0] as [number, number, number], u_settle: 0, u_lamp: [-0.6, 0.5] as [number, number], u_vib: 0, u_hop: 0 }));
  // without WebGL the plate still carries its figure, as the same stipple the section plates use
  const flat = useSyncExternalStore(subscribeNoGl, noGl, () => false);
  const rig = (
    <div className="ch-rig" aria-hidden="true">
      <div className="ch-plate" id="ch-plate">
        {flat && <svg className="ch-fig" viewBox="0 0 100 100" focusable="false"><path d={nodalDots(MODES[START], 72)} /></svg>}
      </div>
      <i className="ch-bow"><b /></i>
      <div className="ch-dial">{MODES.map((k, i) => <i key={k.join()} data-on={i === START ? "" : undefined} />)}</div>
      <div className="ch-read"><b>Mode</b><span className="ch-read-v">{readout(MODES[START])}</span></div>
    </div>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={<div className="ch-bench" aria-hidden="true" />} portraitBackdrop={rig}>
      <ShaderCanvas spec={META.shader} dark={META.dark} uniforms={uniforms} />
    </SiteLayout>
  );
}

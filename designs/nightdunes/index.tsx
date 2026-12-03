"use client";
// Night Dunes: the site as a night walk. A skin on the shared layout (designs/PORTING.md). Behind the whole page is
// the sky (the shader: ultramarine night, cream stars, the Warp streaks from the pointer); over it, fixed to the
// bottom of the screen, three bands of hand-inked dunes (inline SVG, generated once from a seed in dunes.ts) and a
// lone cloaked walker. Scrolling is the walk: the bands slide at different speeds, the walker rides the nearest
// ridge and steps with the ground covered, the far land sinks behind the ridge once the hero has passed, a signpost
// stands where each section begins, and at the very end the land rises again around the camp, the only warm light
// in the look. The portrait is the moon; the name is Bent Letters; the About places sit on the Fog Map; Contact is
// the tent, zipped shut until you pull it open. html.lite / reduced motion: the land is one still drawing under the
// hero that scrolls away with the page, and nothing moves.
import { useRef, type CSSProperties } from "react";
import type { DesignProps } from "@/lib/designs/types";
import { SECTIONS, SECTION_LABELS, type SectionId, type SectionProps, type Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import SharedAbout from "@/components/site/layout/About";
import { META } from "./meta";
import { STAGE, TOP, crest, ridge, type Band } from "./dunes";
import { LAND, TUFTS } from "./land";
import { useNightDunesMotion } from "./motion";
import { XP } from "./experience";
import NightDunesName from "./name-fx";
import NightDunesPortrait from "./portrait-fx";
import TentFrame from "./contact";
import "./nightdunes.css";

const LABELS: Partial<Record<SectionId, string>> = { experience: "Trail", work: "Waymarks", about: "Bearings", contact: "Camp" };
const CRESTS = SECTIONS.map((_, i) => crest(i));
const WALK_X = 380; // where the walker stands along the ridge before the script has measured the screen (motion.ts takes over)
const TWINKLES: [number, number, number][] = [[14, 16, 0], [41, 9, -1.3], [63, 22, -2.2], [88, 12, -0.6], [77, 38, -2.9]]; // left %, top %, delay s

/** A band's box in stage units, for the CSS that sizes it. */
const box = (len: number, top: number) => ({ "--len": len, "--h": STAGE - top }) as CSSProperties;

/** One band of dunes: each dune is its filled body, then its bold and its fine pen lines, so nearer dunes cover the
 *  ones behind. The near band also gets solid ground under its valleys. */
function BandArt({ band, kind }: { band: Band; kind: "far" | "mid" | "near" }) {
  const top = TOP[kind];
  return (
    <svg viewBox={`0 ${top} ${band.len} ${STAGE - top}`} preserveAspectRatio="none" focusable="false">
      {kind === "near" && <rect className="nd-d-fill" x="0" y="900" width={band.len} height={STAGE - 900} />}
      {band.art.map((a, i) => <g key={i}><path className="nd-d-fill" d={a.fill} /><path className="nd-d-bold" d={a.bold} /><path className="nd-d-fine" d={a.fine} /></g>)}
    </svg>
  );
}

/** The walker: a cloaked figure with a wide hat, a scarf and a staff, ink with a cream edge. motion.ts swings the two
 *  legs and the staff with the ground covered. */
function Walker() {
  return (
    <svg viewBox="0 0 60 100" focusable="false">
      <g className="nd-w-staff"><path className="nd-w-edge" d="M45 36L49 99" strokeWidth="4.6" /><path className="nd-w-ink" d="M45 36L49 99" strokeWidth="2.4" /></g>
      <g className="nd-w-la"><path className="nd-w-edge" d="M27 70L26 98L31 98" strokeWidth="6.6" /><path className="nd-w-ink" d="M27 70L26 98L31 98" strokeWidth="4.2" /></g>
      <g className="nd-w-lb"><path className="nd-w-edge" d="M33 70L33 98L38 98" strokeWidth="6.6" /><path className="nd-w-ink" d="M33 70L33 98L38 98" strokeWidth="4.2" /></g>
      <path className="nd-w-scarf" d="M30 25C22 22 12 24 2 31C9 31 13 33 15 37C19 31 25 29 31 30Z" />
      <path className="nd-w-body" d="M30 22C20 30 15 54 14 77C22 80 38 80 46 77C45 54 41 30 30 22Z" />
      <path className="nd-w-edge" d="M36 40C41 41 44 40 46 37" strokeWidth="1.5" />
      <circle className="nd-w-body" cx="30" cy="17" r="7" />
      <path className="nd-w-body" d="M15 14C22 10 38 10 46 14C40 15 36 15 35 12C34 5 26 5 25 12C24 15 20 15 15 14Z" />
    </svg>
  );
}

/** The camp at the end of the walk: an ink tent with a cream door and a small flag, and a fire with its glow. Drawn
 *  about the tent's foot (0, 0); motion.ts stands it on the ridge and drops the fire to the ground beside it. */
function Camp() {
  return (
    <div className="nd-camp">
      <i className="nd-glow" />
      <svg viewBox="-95 -170 270 190" focusable="false">
        <path className="nd-c-ink" d="M-85 4L-7 -120L85 4Z" />
        <path className="nd-c-cream" d="M-7 -103L20 4L-25 4Z" />
        <path className="nd-c-line" d="M-85 4L-47 -57L-7 -120L39 -54L85 4" />
        <path className="nd-c-pole" d="M-7 -120L-8.5 -144L-7.6 -158" />
        <path className="nd-c-fire" d="M-7.6 -158L18.7 -150L-7.6 -140Z" />
        <g className="nd-fire">
          <path className="nd-c-line" d="M107 2L132 -3L157 4M110 -1.5L132 4L156 -3" />
          <path className="nd-c-fire" d="M118.4 -3L115 -24L128.6 -36L130.3 -60L144.8 -31L146.5 -12L140.5 -3Z" />
          <path className="nd-c-core" d="M126 -3L126 -17L132.9 -31L138 -12L136.3 -3Z" />
        </g>
      </svg>
    </div>
  );
}

/** Section ornament: a small inked crest with its slip face, a different dune for every section, and one star. */
function Crest({ index }: { id: SectionId; index: number }) {
  const c = CRESTS[index % CRESTS.length];
  return (
    <svg className="nd-crest" viewBox="0 0 240 64" aria-hidden="true" focusable="false">
      <path className="nd-crest-a" d={c.ridge} />
      <path className="nd-crest-b" d={c.slip + c.hatch} />
      <path className="nd-crest-b" d="M44 8v12M38 14h12" />
    </svg>
  );
}

/** A section title, hand-lettered and written on from the left the first time it arrives (motion.ts sets data-in),
 *  over a brush stroke. The wipe sits on a wrapper, so the shared elastic title effect keeps the h2 to itself. */
function Title({ label, hid }: { id: SectionId; index: number; label: string; hid: string }) {
  return (
    <div className="nd-ttl">
      <div className="nd-ttl-w"><h2 className="ly-title nd-h2" id={hid}>{label}</h2></div>
      <i className="nd-ttl-u" aria-hidden="true" />
    </div>
  );
}

/** About, on the Fog Map: the shared About body, untouched, over a backdrop for its place tiles. With WebGL and motion
 *  the look's shader draws the night map and its cloud behind the tiles (motion.ts hands it their box); otherwise this
 *  backdrop shows a still of the same scene in CSS. */
function About(props: SectionProps) {
  return (
    <div className="nd-about">
      <div className="nd-map" aria-hidden="true"><i className="nd-map-land" /><i className="nd-map-cloud" /></div>
      <SharedAbout {...props} />
    </div>
  );
}

export const SKIN: Skin = {
  id: "nightdunes",
  ...XP,
  rootClass: "nd",
  labels: LABELS,
  sectionClass: (id) => `ly-sec ly-wrap nd-sec nd-sec-${id}`,
  Title,
  SectionOrnament: Crest,
  NameFx: NightDunesName,
  PortraitFx: NightDunesPortrait,
  sections: { about: About },
  ContactFrame: TentFrame,
  contactLead: "The fire is lit",
  // ink ground, cream pen, two ultramarines: the warm colour is kept for the camp
  projectArt: { palette: ["#0C0B12", "#F1E6CA", "#4C63F2", "#A9B6FF"], params: { hole: 0.34, stroke: 0.9 } },
};

/** The whole Night Dunes site: the shared layout over the sky, the land and the walker. */
export default function NightDunes({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useNightDunesMotion(root);
  const hero = (
    <div className="nd-hero" aria-hidden="true">
      {TWINKLES.map(([x, y, d], i) => <i key={i} className="nd-tw" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${d}s` }} />)}
    </div>
  );
  const walkerAt = { transform: `translate3d(calc(var(--nd-u) * ${WALK_X}), calc(var(--nd-u) * ${(ridge(LAND.near.dunes, WALK_X) - STAGE + 4).toFixed(1)}), 0) translate(-50%, 0)` };
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero} portraitBackdrop={<i className="nd-halo" aria-hidden="true" />}>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
      <div className="nd-world" aria-hidden="true">
        <div className="nd-band nd-far" style={box(LAND.far.len, TOP.far)}><BandArt band={LAND.far} kind="far" /></div>
        <div className="nd-band nd-mid" style={box(LAND.mid.len, TOP.mid)}><BandArt band={LAND.mid} kind="mid" /></div>
        <div className="nd-band nd-near" style={box(LAND.near.len, TOP.near)}>
          <BandArt band={LAND.near} kind="near" />
          {SECTIONS.map((id) => <span key={id} className="nd-sign" data-sec={id}><b>{LABELS[id] ?? SECTION_LABELS[id]}</b><i /></span>)}
          <Camp />
        </div>
        <div className="nd-walker" style={walkerAt}><Walker /></div>
        <div className="nd-band nd-fore" style={box(TUFTS.len, TOP.fore)}>
          <svg viewBox={`0 ${TOP.fore} ${TUFTS.len} ${STAGE - TOP.fore}`} preserveAspectRatio="none" focusable="false">
            <path className="nd-t-edge" d={TUFTS.blades} />
            <path className="nd-t-ink" d={TUFTS.blades} />
            {TUFTS.mounds.map((m) => <ellipse key={m.x} className="nd-d-fill" cx={m.x} cy={STAGE} rx={m.rx} ry="18" />)}
          </svg>
        </div>
      </div>
    </SiteLayout>
  );
}

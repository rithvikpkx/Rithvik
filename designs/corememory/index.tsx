"use client";
// Core Memory: a plane of magnetic-core memory under museum light. A skin on the shared layout (designs/PORTING.md).
// The hero is the specimen: the shader (hosted in the hero only, drawn on demand) is the cream mount and the 16 x 11
// plane that really stores the owner's name in ASCII; a read pulse decodes it a word at a time into the read-out
// under the board, the pointer is a brass loupe, a press flips a core. Each section opens with one word line (the
// first letter of its title as eight cores on a wire); Contact is the plane's own frame and window. The portrait's
// click effect is Pinscreen, a second pass of the same shader (portrait-fx.tsx). html.lite / reduced motion: one still.
import { useMemo, useRef, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import { SECTION_LABELS, type SectionId, type Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { addr, bits, encode, glyph, word } from "./plane";
import { useCoreMemoryMotion } from "./motion";
import { XP } from "./experience";
import CoreMemoryName from "./name-fx";
import CoreMemoryPortrait from "./portrait-fx";
import "./corememory.css";

const LABELS: Partial<Record<SectionId, string>> = { experience: "Records", work: "Programs", about: "Contents", play: "Bench", questions: "Queries", contact: "Address" };

/** Section ornament: one word line. The first letter of the section's title, stored as eight cores on a copper wire
 *  (a core holding a 1 glows), with its address, bits, hex and glyph printed at the wire's far end. */
function WordLine({ id, index }: { id: SectionId; index: number }) {
  const byte = (LABELS[id] ?? SECTION_LABELS[id]).toUpperCase().charCodeAt(0);
  return (
    <div className="cm-word" aria-hidden="true">
      <span className="cm-word-c">{[...bits(byte)].map((b, i) => <i key={i} data-on={b === "1" ? "" : undefined} />)}</span>
      <span className="cm-word-t">{addr(index)} · {word(byte)}</span>
    </div>
  );
}

/** Contact frame: the plane's own frame (green laminate, a solder pad for every wire along its top and bottom
 *  edges) around an ivory window that holds the shared copy and the contact cloud. */
function ContactFrame({ children }: { children: ReactNode }) {
  return <div className="cm-frame"><div className="cm-window">{children}</div></div>;
}

export const SKIN: Skin = {
  id: "corememory",
  ...XP,
  rootClass: "cm",
  labels: LABELS,
  sectionClass: () => "ly-sec ly-wrap cm-sec",
  titleClass: "cm-h2",
  SectionOrnament: WordLine,
  NameFx: CoreMemoryName,
  PortraitFx: CoreMemoryPortrait,
  ContactFrame,
  contactLead: "Write to this address",
  projectArt: { palette: ["#E6DECF", "#2E2722", "#A9622A", "#26302A"], params: { hole: 0.36, stroke: 1 } },
};

/** The whole Core Memory site: the shared layout with the plane (shader host) and its read-out in the hero. */
export default function CoreMemory({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useCoreMemoryMotion(root, content.name);
  const codes = useMemo(() => encode(content.name), [content.name]);
  const hero = (
    <>
      <div className="cm-plane" id="cm-plane" aria-hidden="true" />
      {/* the read-out: the decoded string with the byte being read marked, then that byte's bits, hex and glyph */}
      <div className="cm-read" aria-hidden="true">
        <span className="cm-read-s">{Array.from(codes, (b, i) => <i key={i}>{glyph(b)}</i>)}</span>
        <span className="cm-read-w">{word(codes[0])}</span>
      </div>
    </>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero}>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

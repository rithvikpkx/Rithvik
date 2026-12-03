"use client";
// Kintsugi: celadon stoneware mended in gold. A skin on the shared layout (designs/PORTING.md). The hero is the piece
// itself (the shared shader, glaze mode): lit crackle glaze over a bare clay foot, seams of raised gold lacquer, the
// pointer as the lamp; a click breaks it where it lands and gold runs along the new crack (three mends at most). The
// name is iron brushwork under the glaze. Below, the page is washi paper: section rules and card corners are gold
// mends, tiles are glazed, and Contact is a suminagashi ink bath (the same shader, bath mode, re-hosted there while it
// is in view) that clicks drop ink into, drags comb, and each contact button stains with its own colour.
// html.lite / reduced motion: the first seam already gilded, the lamp at rest, the designed seed bath.
import { useRef, type ReactNode } from "react";
import type { DesignProps } from "@/lib/designs/types";
import type { SectionId, Skin } from "@/lib/designs/skin";
import SiteLayout from "@/components/site/layout/SiteLayout";
import ShaderCanvas from "@/components/site/ShaderCanvas";
import { META } from "./meta";
import { crackleUrl, seamPath } from "./crackle";
import { useKintsugiMotion } from "./motion";
import { XP } from "./experience";
import KintsugiName from "./name-fx";
import KintsugiPortrait from "./portrait-fx";
import "./kintsugi.css";

const GOLD = "<linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='%238A6418'/><stop offset='.42' stop-color='%23E3B85A'/><stop offset='.52' stop-color='%23FFF0C2'/><stop offset='.62' stop-color='%23C9962E'/><stop offset='1' stop-color='%237A5712'/></linearGradient>";
// a gold mend across a card's corner (paths in a 120 x 90 box, anchored top right)
const MEND = `url("data:image/svg+xml,${`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 90'><defs>${GOLD}</defs><g fill='none' stroke='url(%23g)' stroke-linecap='round' stroke-linejoin='round'><path d='M121 7L98 19L85 16L72 33L59 36L46 55L31 61L22 91' stroke-width='2.6'/><path d='M85 16L80 5L71-1' stroke-width='1.8'/></g></svg>`.replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
// page-wide surface tokens, built once (deterministic, so the server and the client agree)
const TOKENS = `:root[data-design="kintsugi"]{--kt-crackle:${crackleUrl()};--kt-crackle-fine:${crackleUrl(120, "rgba(74,52,30,.22)", 0.7)};--kt-mend:${MEND}}`;

/** Section ornament: a gold seam across the column, each section's own crack, laid in as it scrolls into view. */
function Seam({ index }: { id: SectionId; index: number }) {
  const [main, branch] = seamPath(index);
  return (
    <svg className="kt-seam" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path className="kt-seam-crack" d={main} />
      <path className="kt-seam-gold" d={main} pathLength={1} />
      <path className="kt-seam-gold kt-seam-br" d={branch} pathLength={1} />
    </svg>
  );
}

/** Contact frame: a tray of water on washi. The shader's ink bath is hosted here (#kt-bath) while Contact is in view;
 *  the copy floats on it as paper slips and the contact cloud sits on the water. */
function ContactFrame({ children }: { children: ReactNode }) {
  return (
    <div className="kt-tray">
      <div className="kt-bath" id="kt-bath" aria-hidden="true" />
      <div className="kt-tray-in">{children}</div>
      <p className="kt-tray-hint" aria-hidden="true">Tap to drop ink · drag to comb</p>
    </div>
  );
}

export const SKIN: Skin = {
  id: "kintsugi",
  ...XP,
  rootClass: "kt",
  labels: { work: "Pieces", experience: "Firings", about: "Maker", play: "Studio", contact: "Write" },
  sectionClass: (id) => `ly-sec ly-wrap kt-sec kt-sec-${id}`,
  titleClass: "kt-h2",
  SectionOrnament: Seam,
  NameFx: KintsugiName,
  PortraitFx: KintsugiPortrait,
  ContactFrame,
  contactLead: "Every message leaves a ring",
  projectArt: { palette: ["var(--kt-cel, #A9C4B6)", "var(--kt-iron, #2A1C13)", "var(--kt-gold, #C9962E)", "var(--kt-verm, #B8412C)"], params: { hole: 0.32, stroke: 0.85 } },
};

/** The whole Kintsugi site: the glazed piece in the hero, washi below, the ink bath in Contact; one shader for both. */
export default function Kintsugi({ content }: DesignProps) {
  const root = useRef<HTMLDivElement>(null);
  useKintsugiMotion(root);
  const hero = (
    <>
      <div className="kt-glaze" id="kt-glaze" aria-hidden="true" />
      <i className="kt-gloss" aria-hidden="true" />
      <span className="kt-seal" aria-hidden="true"><b>R</b><b>K</b></span>
    </>
  );
  return (
    <SiteLayout content={content} skin={SKIN} rootRef={root} hero={hero}>
      <style dangerouslySetInnerHTML={{ __html: TOKENS }} />
      {/* the gold the section seams are stroked with: lacquer with a few glints along its run */}
      <svg className="kt-defs" width="0" height="0" aria-hidden="true" focusable="false">
        <linearGradient id="kt-gold-h" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8A6418" /><stop offset=".18" stopColor="#D9AE4E" /><stop offset=".24" stopColor="#FFF0C2" /><stop offset=".3" stopColor="#C9962E" />
          <stop offset=".55" stopColor="#A97D22" /><stop offset=".68" stopColor="#E9C46C" /><stop offset=".74" stopColor="#FFF6D6" /><stop offset=".8" stopColor="#C9962E" /><stop offset="1" stopColor="#7A5712" />
        </linearGradient>
      </svg>
      <ShaderCanvas spec={META.shader} dark={META.dark} />
    </SiteLayout>
  );
}

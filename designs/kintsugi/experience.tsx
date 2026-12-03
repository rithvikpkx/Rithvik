"use client";
// Kintsugi's Experience pieces: a hairline crack down the column that fills with gold lacquer as you scroll (a bead of
// wet gold at its head), and the official Purdue P as a glazed tile: the letter in iron glaze with a celadon band and a
// gold-lacquer face whose sheen follows the pointer, the tile once broken across and mended in gold.
import type { Skin } from "@/lib/designs/skin";
import "./experience.css";

/** The crack between stations, its gold laid in behind the scroll, a bead of wet lacquer at the brush. */
function GoldSeam() {
  return <><i className="xp-track kx-crack" /><i className="xp-fill kx-gold" /><i className="xp-head"><b className="kx-bead" /></i></>;
}

/** The P on a glazed tile, every layer through the official masks (purdue.css), so the letter's shape never changes;
 *  the mend is drawn over the tile and the letter, never into their outline. */
function MendedTile() {
  return (
    <div className="kx-obj">
      <i className="kx-tile" />
      <i className="kx-sil" />
      <i className="kx-ring" />
      <i className="kx-face" />
      <i className="kx-sheen" />
      <svg className="kx-mend" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id="kx-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8A6418" /><stop offset=".45" stopColor="#E3B85A" /><stop offset=".52" stopColor="#FFF0C2" /><stop offset=".6" stopColor="#C9962E" /><stop offset="1" stopColor="#7A5712" />
          </linearGradient>
        </defs>
        <path className="kx-mend-crack" d="M6 22L19 30L27 27L38 41L52 44L61 58L73 61L84 76L95 80" />
        <path d="M6 22L19 30L27 27L38 41L52 44L61 58L73 61L84 76L95 80" />
        <path d="M52 44L57 31L66 24L71 12" />
      </svg>
    </div>
  );
}

export const XP: Pick<Skin, "ExperienceConnector" | "EducationObject"> = { ExperienceConnector: GoldSeam, EducationObject: MendedTile };

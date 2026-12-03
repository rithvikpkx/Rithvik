// Departures' education object as data: the official Purdue P (sampled once into components/site/layout/purdue-grid,
// never redrawn) laid out as a board of flap tiles, one tile per sample. Each row becomes up to three SVG sub-paths,
// one per layer of the mark (outline, ring, face), so a row can flip in as one strip and keep the true silhouette.
import { PIXEL } from "../../components/site/layout/purdue-grid.ts";

/** One row of tiles: the sub-path of each layer's tiles (empty when the row has none of that layer). */
export type MosaicRow = { o: string; r: string; f: string };

/** Tiles are inset this much from their cell, leaving the housing showing between them. */
export const INSET = 0.07;

/** The grid's size in tiles. */
export const COLS = Math.max(...PIXEL.map((r) => r.length));
export const ROWS = PIXEL.length;

/** Lays a sampled grid ("." empty, "o" outline, "r" ring, "f" face) out as tile rows in tile units. */
export function mosaic(grid: readonly string[] = PIXEL): MosaicRow[] {
  const s = 1 - 2 * INSET;
  return grid.map((line, y) => {
    const out: MosaicRow = { o: "", r: "", f: "" };
    for (let x = 0; x < line.length; x++) {
      const k = line[x] as keyof MosaicRow;
      if (k === "o" || k === "r" || k === "f") out[k] += `M${x + INSET} ${y + INSET}h${s}v${s}h${-s}z`;
    }
    return out;
  });
}

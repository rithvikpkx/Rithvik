import { buildLand, buildTufts } from "./dunes";

/** The land, drawn once when the look's chunk loads: index.tsx renders its paths, motion.ts walks its near ridge. */
export const LAND = buildLand();
/** The dry-grass tufts in front of everything. */
export const TUFTS = buildTufts();

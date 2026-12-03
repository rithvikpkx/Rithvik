/** What a tour can show of RAG itself: the page elements a "feature" stop points at, and the live demos a "demo" stop
 *  runs (and its "undo" stop takes back). Data only, so lib/agent/tour.ts builds lines from it and the page driver
 *  (components/site/agent/tourDemos.ts) acts on it. A tour never opens the composer, a meeting request, recruiter
 *  mode or a game, never draws on the whiteboard or runs X-ray, and never touches the visitor's own drawing or photo:
 *  those are described, never run. Pure (relative imports only) so node:test can load it. */
import { VIBE_BY_NAME } from "../darkroom/vibes.ts";

/** UI a "feature" stop points at (the cursor glides there and a ring pulses; no click), by the first visible match.
 *  An empty list is a feature with nothing on screen to point at (the whiteboard, memory): the line describes it. */
export const TOUR_FEATURES = {
  voice: [".vo-live"],
  cursor: [".ag-cursor"],
  looks: [".theme-dial-aside .sw-origin", ".sw-puck"],
  memory: [".s-memory"],
  whiteboard: [],
} as const satisfies Record<string, readonly string[]>;
export type TourFeature = keyof typeof TOUR_FEATURES;

/** The live demos: switching the site to another look, and a Darkroom preset on Rithvik's portrait. Both cost only
 *  the fx class, both are undone by a later "undo" stop, and the driver undoes any still pending when the tour ends. */
export const TOUR_DEMOS = ["look", "darkroom"] as const;
export type TourDemo = (typeof TOUR_DEMOS)[number];

/** The Darkroom preset the demo applies: a still, cheap stack that reads at a glance (not an animated one). */
export const TOUR_PRESET = "8-bit";
/** The preset's display title, for the line. */
export const TOUR_PRESET_TITLE = VIBE_BY_NAME.get(TOUR_PRESET)?.title ?? TOUR_PRESET;
/** How many effects Darkroom has (tested against its registry, which is too heavy to import into the agent chunk). */
export const DARKROOM_EFFECTS = 29;

/** The looks a tour may show off, best first: striking, light to load, and none of them the three.js scene. */
export const DEMO_LOOKS = ["prism", "starlight", "nimbus", "glyph"] as const;

/** The look the demo switches to: the first of DEMO_LOOKS on offer that isn't the visitor's own, or null. */
export function demoLook(current: string, offered: readonly { id: string; name: string }[]): { id: string; name: string } | null {
  for (const id of DEMO_LOOKS) {
    const hit = offered.find((o) => o.id === id);
    if (hit && hit.id !== current) return hit;
  }
  return null;
}

/** True for a known feature or demo name (a step's target is checked against these before it runs). */
export const isTourFeature = (v: unknown): v is TourFeature => typeof v === "string" && Object.hasOwn(TOUR_FEATURES, v);
export const isTourDemo = (v: unknown): v is TourDemo => typeof v === "string" && (TOUR_DEMOS as readonly string[]).includes(v);

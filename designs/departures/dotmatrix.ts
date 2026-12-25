// Departures' portrait effect, Dot Matrix, as data: the three LED dot stages (cell pitch and the dot radii for dim,
// mid and bright samples, fed to the SVG filters in portrait-fx.tsx) and the wake-up front, a stair-stepped diagonal
// mask with a little per-cell jitter that the CSS slides from the bottom-left corner to the top-right.
import { hash2 } from "./rift.ts";

/** One dot stage: the LED pitch in CSS px and the dilate radius for dim / mid / bright samples (a dot is 2 + 2r px). */
export type Stage = { pitch: number; r: [number, number, number] };

/** Coarse to fine. Each stage's dots leave a dark gap, so it always reads as LEDs, never as a mosaic. */
export const STAGES: Stage[] = [
  { pitch: 20, r: [3, 5, 7] },
  { pitch: 10, r: [1, 2, 3] },
  { pitch: 6, r: [1, 1, 2] },
];

/** Luminance to LED colour: the board's amber, deep in the shadows, nearly white where the face catches the light. */
export const LED = { r: "0.22 0.86 1 1 1", g: "0.05 0.4 0.7 0.86 0.97", b: "0 0.04 0.14 0.36 0.78" };

/** The wake-up front as a CSS image: a k×k grid of the element (the mask is drawn 3× the element so it can slide
 *  across), opaque below a jittered anti-diagonal, transparent above. Row runs keep it to ~100 rectangles. */
export function sweepMask(k = 12, seed = 1): string {
  const K = Math.max(2, Math.round(k)) * 3, d: string[] = [];
  for (let j = 0; j < K; j++) {
    let run = -1;
    for (let i = 0; i <= K; i++) {
      // 0 at the bottom-left corner, 1 at the top-right; the jitter keeps the front ragged, one cell at a time
      const u = (i + 0.5 + (K - j - 0.5)) / (2 * K) + (hash2(i + seed * 97, j) - 0.5) * 0.06;
      const on = i < K && u < 0.5;
      if (on && run < 0) run = i;
      if (!on && run >= 0) { d.push(`M${run} ${j}h${i - run}v1h${run - i}z`); run = -1; }
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${K} ${K}' preserveAspectRatio='none' shape-rendering='crispEdges'><path d='${d.join("")}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

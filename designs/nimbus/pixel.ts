// Nimbus pixel art + the visitor's sky, ported 1:1 from docs/mockups/v7/themes/nimbus.js. Every helper
// returns an SVG string built from our own constants (never user input), rendered via innerHTML so the
// thousands of 1-unit rects stay out of React's tree.
import type { ShaderSpec } from "@/lib/designs/types";

type Grid = { w: number; h: number; c: string[] };
type Map = Record<string, string>;

/* ───────── the visitor's sky: four palettes keyed to their local hour ───────── */
export type SkyKey = "dawn" | "day" | "dusk" | "night";
export const SKIES: Record<SkyKey, { label: string; c: [string, string, string, string] }> = {
  dawn: { label: "Dawn", c: ["#FFFFFF", "#FFE3D2", "#9ED0FF", "#4AACFF"] },
  day: { label: "Daylight", c: ["#FFFFFF", "#C4E6FF", "#6CC4FF", "#0A9BFF"] },
  dusk: { label: "Golden hour", c: ["#FFF9F1", "#FFD8BC", "#F5A5AA", "#6E7FE4"] },
  night: { label: "Night sky", c: ["#F1F4FF", "#BFC9F5", "#6E7ED5", "#38479C"] },
};

/** Sky band for a local hour (0..24). */
export const skyOf = (h: number): SkyKey => (h >= 5 && h < 8 ? "dawn" : h >= 8 && h < 17 ? "day" : h >= 17 && h < 20 ? "dusk" : "night");

/** The visitor's hour, or `?hour=` for screenshots/QA. */
export function visitorHour(search: string, now = new Date()): number {
  const q = new URLSearchParams(search).get("hour");
  return q !== null && q !== "" && !isNaN(+q) ? ((+q % 24) + 24) % 24 : now.getHours() + now.getMinutes() / 60;
}

/** The registry's shader with the sun/moon baked onto the visitor's hour and their sky's palette. */
export function skyShader(base: ShaderSpec, hr: number): ShaderSpec {
  const sky = skyOf(hr), night = sky === "night";
  const fr = Math.min(1, Math.max(0, night ? ((hr - 18 + 24) % 24) / 12 : (hr - 6) / 12));
  const sx = 0.14 + 0.72 * fr, sy = 0.6 + 0.28 * Math.sin(Math.PI * fr);
  const source = base.source
    .replace(/#define SUN vec2\([^)]*\)/, `#define SUN vec2(${sx.toFixed(3)}, ${sy.toFixed(3)})`)
    .replace(/#define NIGHT [\d.]+/, `#define NIGHT ${night ? "1." : "0."}`);
  return { ...base, source, colors: [...SKIES[sky].c] };
}

/* ───────── raster helpers (1 unit = 1 pixel) ───────── */
const grid = (w: number, h: number): Grid => ({ w, h, c: new Array(w * h).fill("") });
const put = (g: Grid, x: number, y: number, v: string) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < g.w && y < g.h) g.c[y * g.w + x] = v; };
const line = (g: Grid, x0: number, y0: number, x1: number, y1: number, v: string) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1; for (let i = 0; i <= n; i++) put(g, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, v); };
const poly = (g: Grid, pts: number[][], v: string) => { for (let i = 1; i < pts.length; i++) line(g, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], v); };
const disc = (g: Grid, cx: number, cy: number, r: number, v: string) => { for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (Math.hypot(x - cx, y - cy) <= r + 0.15) put(g, x, y, v); };
const rectF = (g: Grid, x: number, y: number, w: number, h: number, v: string) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(g, x + i, y + j, v); };
const rng = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };

/** Merges same-valued horizontal runs into rects; `map` turns semantic values into classes. */
function runs(g: Grid, map: Map = {}): string {
  let out = "";
  for (let y = 0; y < g.h; y++) {
    let x = 0;
    while (x < g.w) {
      const v = g.c[y * g.w + x]; let e = x + 1;
      while (e < g.w && g.c[y * g.w + e] === v) e++;
      if (v) out += `<rect x="${x}" y="${y}" width="${e - x}" height="1" class="${map[v] || v}"/>`;
      x = e;
    }
  }
  return out;
}
const svg = (g: Grid, map: Map, cls = "") => `<svg class="nb-px ${cls}" viewBox="0 0 ${g.w} ${g.h}" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${runs(g, map)}</svg>`;


/** The checker patterns the k01/k12/k23 classes fill with. */
export const DEFS = `<defs>${[["k01", "p0", "p1"], ["k12", "p1", "p2"], ["k23", "p2", "p3"]].map(([id, a, b]) => `<pattern id="nb-${id}" width=".5" height=".5" patternUnits="userSpaceOnUse"><rect width=".5" height=".5" class="${a}"/><rect width=".25" height=".25" class="${b}"/><rect x=".25" y=".25" width=".25" height=".25" class="${b}"/></pattern>`).join("")}</defs>`;

/** A loose pixel cloud sprite (white body, pale underside, dithered rim). */
export function cloud(seed: number, w = 22, h = 9, map: Map = { w: "p3", p: "p2" }) {
  const g = grid(w, h), r = rng(seed), big = h * (0.5 + r() * 0.08);
  rectF(g, 1, h - 3, w - 2, 3, "w");
  disc(g, w * (0.5 + (r() - 0.5) * 0.16), h - 1 - big, big, "w");
  disc(g, w * (0.24 + r() * 0.06), h - 1 - big * 0.62, big * 0.62, "w");
  disc(g, w * (0.76 - r() * 0.06), h - 1 - big * 0.5, big * 0.5, "w");
  for (let x = 0; x < w; x++) for (let y = h - 1; y >= 0; y--) { if (g.c[y * w + x] === "w") { if (y === h - 1 || (y === h - 2 && (x + y) % 2)) g.c[y * w + x] = "p"; break; } }
  return svg(g, map);
}

export type GlyphKind = "sun" | "moon" | "part" | "bolt";
/** Tiny 9×9 weather glyphs for the forecast card. */
export function glyph(kind: GlyphKind) {
  const g = grid(9, 9);
  if (kind === "sun") { disc(g, 4, 4, 2.1, "y"); [[4, 0], [4, 8], [0, 4], [8, 4], [1, 1], [7, 1], [1, 7], [7, 7]].forEach(([x, y]) => put(g, x, y, "y")); }
  if (kind === "moon") { disc(g, 4, 4, 3.2, "m"); disc(g, 5.6, 3, 2.6, ""); put(g, 7, 7, "y"); put(g, 8, 1, "y"); }
  if (kind === "part") { disc(g, 5.5, 3, 2, "y"); disc(g, 2.6, 6, 1.7, "c"); disc(g, 5, 5.6, 2.1, "c"); rectF(g, 1, 7, 7, 1, "c"); }
  if (kind === "bolt") { poly(g, [[5, 0], [2, 4], [5, 4], [3, 8]], "y"); put(g, 4, 4, "y"); }
  return svg(g, { y: "ps", m: "pm", c: "pc" }, "nb-glyph");
}

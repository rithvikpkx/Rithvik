/** Darkroom vibes: curated effect stacks that reliably look good, so "make it a 90s VHS tape" lands on a tuned recipe
 *  instead of whatever the model improvises. Each recipe names effect ids from the registry with partial parameters;
 *  anything left out takes the effect's default (fill() at apply time). Pure (no "@/" imports) so node:test and the
 *  server can load it. */

/** One step of a recipe: an effect id, how strongly it mixes in (default 1) and the parameters that differ from default. */
export type VibeStep = { id: string; intensity?: number; params?: Record<string, number> };
/** A named recipe: `name` is what the agent passes, `title` what a button shows, `words` what a visitor might say. */
export type Vibe = { name: string; title: string; words: string[]; steps: VibeStep[] };

export const VIBES: Vibe[] = [
  { name: "vhs-90s", title: "VHS-90s", words: ["vhs", "90s", "tape", "camcorder"], steps: [
    { id: "vhs", params: { bleed: 8, track: 0.55, snow: 0.45 } }, { id: "chroma", params: { amount: 10, mode: 1 } }, { id: "scanlines", intensity: 0.7, params: { pitch: 3 } }] },
  { name: "newspaper", title: "Newspaper", words: ["newspaper", "print", "halftone", "newsprint"], steps: [
    { id: "halftone", params: { size: 7, angle: 45 } }, { id: "threshold", intensity: 0.35, params: { level: 0.5, soft: 0.12 } }] },
  { name: "risograph", title: "Risograph", words: ["riso", "risograph", "zine", "screenprint"], steps: [
    { id: "cmyk", params: { size: 7, shift: 2 } }, { id: "pointillism", intensity: 0.45, params: { dot: 5 } }] },
  { name: "terminal", title: "Terminal", words: ["terminal", "ascii", "hacker", "green screen"], steps: [
    { id: "ascii", params: { cell: 8, set: 0, ink: 0 } }, { id: "nightvision", intensity: 0.8, params: { gain: 1.6, noise: 0.25 } }] },
  { name: "security-cam", title: "Security cam", words: ["security", "cctv", "surveillance", "footage"], steps: [
    { id: "duotone", params: { shadow: 200, light: 80, contrast: 1.35 } }, { id: "vhs", intensity: 0.6, params: { bleed: 3, track: 0.3, snow: 0.6 } }, { id: "scanlines", intensity: 0.6, params: { pitch: 2, curve: 0.5 } }] },
  { name: "thermal", title: "Thermal", words: ["thermal", "heat", "infrared", "predator"], steps: [
    { id: "thermal", params: { contrast: 1.3 } }] },
  { name: "oil-paint", title: "Oil paint", words: ["oil", "paint", "painting", "painterly"], steps: [
    { id: "kuwahara", params: { radius: 5, sat: 1.25 } }] },
  { name: "8-bit", title: "8-bit", words: ["8-bit", "pixel", "game boy", "retro game"], steps: [
    { id: "blockify", params: { block: 9, bevel: 0 } }, { id: "bayer", params: { size: 1, scale: 2, pal: 3 } }] },
  { name: "blueprint", title: "Blueprint", words: ["blueprint", "technical", "schematic", "architect"], steps: [
    { id: "duotone", params: { shadow: 220, light: 200, contrast: 1.2 } }, { id: "edges", params: { strength: 2.4, mode: 2 } }] },
  { name: "matrix", title: "Matrix", words: ["matrix", "code rain", "digital rain"], steps: [
    { id: "matrix", params: { cell: 12, hue: 135 } }] },
  { name: "glitch-art", title: "Glitch art", words: ["glitch", "broken", "corrupted", "databend"], steps: [
    { id: "pixelsort", params: { lo: 0.25, hi: 0.8 } }, { id: "glitch", params: { amount: 0.6 } }, { id: "chroma", intensity: 0.8, params: { amount: 14 } }] },
  { name: "sketch", title: "Sketch", words: ["sketch", "pencil", "drawing", "engraving"], steps: [
    { id: "crosshatch", params: { pitch: 5, wobble: 0.5 } }] },
  { name: "stained-glass", title: "Stained glass", words: ["stained glass", "mosaic", "church window", "cells"], steps: [
    { id: "voronoi", params: { cells: 70, edge: 1.6 } }] },
  { name: "contour-map", title: "Contour map", words: ["contour", "topographic", "map", "elevation"], steps: [
    { id: "contour", params: { levels: 16, smooth: 3 } }] },
];

export const VIBE_BY_NAME = new Map(VIBES.map((v) => [v.name, v]));

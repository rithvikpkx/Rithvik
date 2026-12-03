// Flinqué's dial arithmetic: the rose engine's cams and the re-cut between two of them, where the dial, its lamp and
// the text reserve sit inside the hero, the printed seconds track, and the applied numerals. Pure, so node:test can
// check it (dial.test.ts).

/** One cam for the rose engine: how many lobes it cuts per turn, how deep the wave is (a share of the radius) and how
 *  far the pattern twists from the centre to the rim (in turns of the wave's phase, scaled to the hero's width). */
export type Cam = readonly [lobes: number, depth: number, twist: number];

/** The cams a press cycles through, the first being the one the dial is cut with on load. */
export const CAMS: readonly Cam[] = [[12, 0.034, 0], [18, 0.02, 1], [8, 0.055, 0], [24, 0.013, -1.6], [5, 0.07, 0.5]];

/** How long one re-cut takes, in milliseconds. */
export const RECUT_MS = 1100;

/** The sub-dial's radius as a share of the portrait figure's width: just outside the orbiting buttons and the track. */
export const SUB = 0.58;

/** An axis-aligned box in viewport pixels (a DOMRect fits). */
export type Box = { left: number; top: number; right: number; bottom: number };

/** The `u_rose` uniform part-way through a re-cut (`morph` 0..1, 1 = settled): the wave flattens to plain rings, the
 *  cam is swapped while nothing shows, then the new wave rises. Twist is per CSS px, so it scales with `width`. */
export function roseAt(from: Cam, to: Cam, morph: number, width: number): [number, number, number] {
  const m = Math.min(1, Math.max(0, morph)), src = m < 0.5 ? from : to;
  const k = m < 0.5 ? 1 - m * 2 : m * 2 - 1;
  return [src[0], src[1] * k * k * (3 - 2 * k), (src[2] * 4.2) / Math.max(200, width)];
}

/** The smallest box around every non-empty box given, or null when there is none (text not laid out yet). */
export function union(boxes: readonly Box[]): Box | null {
  let out: Box | null = null;
  for (const b of boxes) {
    if (!(b.right - b.left > 0.5 && b.bottom - b.top > 0.5)) continue;
    out = out ? { left: Math.min(out.left, b.left), top: Math.min(out.top, b.top), right: Math.max(out.right, b.right), bottom: Math.max(out.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  }
  return out;
}

/** The `u_text` uniform: the text reserve as centre and half-size in the host's own pixels, grown by `pad`. With no
 *  text it is an empty box far off the dial, so nothing is smoked. */
export function reserve(text: Box | null, host: Box, pad: number): [number, number, number, number] {
  if (!text) return [-9999, -9999, 0, 0];
  return [(text.left + text.right) / 2 - host.left, (text.top + text.bottom) / 2 - host.top, (text.right - text.left) / 2 + pad, (text.bottom - text.top) / 2 + pad];
}

/** The `u_dial` uniform: the dial's centre (the middle of the portrait figure) in the host's pixels and the sub-dial's
 *  radius. */
export function dialOf(figure: Box, host: Box): [number, number, number] {
  return [(figure.left + figure.right) / 2 - host.left, (figure.top + figure.bottom) / 2 - host.top, (figure.right - figure.left) * SUB];
}

/** Where the lamp hangs when nobody holds it: up and to the left of the sub-dial, so the sunray crosses it. As the
 *  hero scrolls away (`swing` 0..1) it drifts across to the right, so the ray also turns where there is no pointer. */
export function restLamp(cx: number, cy: number, r0: number, swing = 0): [number, number] {
  const s = Math.min(1, Math.max(0, swing));
  return [cx + r0 * (1.5 * s - 0.7), cy - r0 * (1.2 - 0.4 * s)];
}

/** The lamp as -1..1 across the hero (0 = its middle), for the CSS that throws the letters' shadows away from it. */
export function lampVars(x: number, y: number, w: number, h: number): [number, number] {
  const c = (v: number) => Math.max(-1, Math.min(1, v));
  return [c((x / Math.max(1, w) - 0.5) * 2), c((y / Math.max(1, h) - 0.5) * 2)];
}

/** The lamp's bearing from the dial centre in degrees, clockwise from 12 o'clock (what a CSS conic gradient starts from). */
export function lampAngle(x: number, y: number, cx: number, cy: number): number {
  return (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
}

/** One printed tick of the seconds track, in a box where the figure spans -50..50. */
export type Tick = { x1: number; y1: number; x2: number; y2: number; major: boolean };

/** Sixty ticks between two radii, every fifth one longer (it starts at `rMajor`) and flagged as major. */
export function ticks(rMinor = 51.4, rMajor = 50.4, rOuter = 53): Tick[] {
  const f = (v: number) => Math.round(v * 100) / 100;
  return Array.from({ length: 60 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2, x = Math.sin(a), y = -Math.cos(a), major = i % 5 === 0, r1 = major ? rMajor : rMinor;
    return { x1: f(x * r1), y1: f(y * r1), x2: f(x * rOuter), y2: f(y * rOuter), major };
  });
}

/** How far the seconds marker has turned since `baseSec` (a whole second), in degrees. It keeps counting past 360, so
 *  the marker never spins back at the top of the minute. */
export function secondsTurn(nowMs: number, baseSec: number): number {
  return (Math.floor(nowMs / 1000) - baseSec) * 6;
}

const ROMAN: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];

/** A small positive whole number as the Roman numeral a dial would carry (1 = I, 4 = IV, 6 = VI); empty below 1. */
export function roman(n: number): string {
  let v = Math.max(0, Math.floor(n)), out = "";
  for (const [k, s] of ROMAN) while (v >= k) { out += s; v -= k; }
  return out;
}

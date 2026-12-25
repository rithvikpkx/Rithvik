// Photoelastic's optics, kept pure so it can be tested: the isochromatic colour of a fringe order in a dark-field
// circular polariscope (the same 12-wavelength sum the shader runs), the CSS ramps and SVG tables built from it, and
// the little bits of loading-frame mechanics the hero's motion uses (the jaw turn, the load spring, the readout).

const NS = 12; // wavelength samples between 400 and 700 nm, as in the shader
const L0 = 0.55; // the reference wavelength (µm) the fringe order is counted at

/** A Gaussian bump, the building block of the rough RGB response curves. */
const gs = (x: number, m: number, s: number) => { const d = (x - m) / s; return Math.exp(-d * d); };

/** Approximate RGB sensitivity at wavelength `l` (µm); the shader carries the same curves. */
function spec(l: number): [number, number, number] {
  return [gs(l, 0.6, 0.055) + 0.22 * gs(l, 0.43, 0.03), gs(l, 0.545, 0.05), gs(l, 0.455, 0.045)];
}

// per-channel sum of the response, so a fully transmitted pixel (I = 1 at every wavelength) is exactly white
const NORM = (() => {
  const n = [0, 0, 0];
  for (let i = 0; i < NS; i++) { const s = spec(0.4 + 0.025 * (i + 0.5)); n[0] += s[0]; n[1] += s[1]; n[2] += s[2]; }
  return n;
})();

export type RGB = [number, number, number];

/** The colour light of fringe order `n` comes out as between crossed circular polarisers, sRGB 0..255: black at 0,
 *  then grey, white, straw, the first-order red-violet, blue, green, and paler pastels with each order after. */
export function iso(n: number): RGB {
  const c = [0, 0, 0];
  for (let i = 0; i < NS; i++) {
    const l = 0.4 + 0.025 * (i + 0.5), s = Math.sin((Math.PI * n * L0) / l), I = s * s, w = spec(l);
    c[0] += I * w[0]; c[1] += I * w[1]; c[2] += I * w[2];
  }
  const m = (c[0] / NORM[0] + c[1] / NORM[1] + c[2] / NORM[2]) / 3;
  // the raw sum is greyish (every wavelength leaks a little): push it 25% away from its grey, then encode for sRGB
  return c.map((v, k) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, m + (v / NORM[k] - m) * 1.25)), 1 / 2.2))) as RGB;
}

/** "#rrggbb" for an sRGB triple. */
export const hex = (c: RGB) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

/** Colour stops for fringe orders `from`..`to` over 0..100% of a gradient, `steps` + 1 of them. */
export function isoStops(from: number, to: number, steps = 48): string {
  const out: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, c = iso(from + (to - from) * t);
    out.push(`rgb(${c[0]},${c[1]},${c[2]}) ${(t * 100).toFixed(1)}%`);
  }
  return out.join(",");
}

/** The calibration strip: fringe orders 0..`orders` as a linear gradient along `dir`. */
export const ramp = (dir = "90deg", orders = 4, steps = 48) => `linear-gradient(${dir},${isoStops(0, orders, steps)})`;

/** Stops for a stress concentration seen from its contact point outward: order `peak` at the point, falling as a
 *  power of the distance (fringes crowd near the load and spread out away from it) to order `rim` at 100%. */
export function contactStops(peak = 3.6, rim = 0.45, steps = 40): string {
  const out: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, c = iso(rim + (peak - rim) * Math.pow(1 - t, 1.8));
    out.push(`rgb(${c[0]},${c[1]},${c[2]}) ${(t * 100).toFixed(1)}%`);
  }
  return out.join(",");
}

/** SVG feFuncR/G/B tableValues that map luminance 0..1 onto fringe orders 0..`orders` (the portrait under load). */
export function isoTable(orders = 3, n = 64): { r: string; g: string; b: string } {
  const r: string[] = [], g: string[] = [], b: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = iso((i / (n - 1)) * orders);
    r.push((c[0] / 255).toFixed(3)); g.push((c[1] / 255).toFixed(3)); b.push((c[2] / 255).toFixed(3));
  }
  return { r: r.join(" "), g: g.join(" "), b: b.join(" ") };
}

/** The fringe order a section reads on the calibration strip: the page loads up from about half an order to three
 *  and a half as you go down it. */
export function orderFor(index: number, count: number): number {
  return Math.round((0.5 + (Math.max(0, Math.min(index, count - 1)) * 3) / Math.max(1, count - 1)) * 10) / 10;
}

// ───────── the loading frame ─────────

/** The disc's radius in the portrait's 400-unit reference box (tether/geometry.ts): wider than the photo (112), so a
 *  ring of fringes shows round it, and inside the figure, so the jaws meet its rim on screen. */
export const DISC_R = 180;
/** The jaws' resting axis (radians, y down): a little off vertical, so the fringes read as loaded, not posed. */
export const REST_ANGLE = -Math.PI / 2 + 0.38;
/** Fringe-order constant of the disc (stress-optic coefficient x thickness, in the shader's units). */
export const K = 1.6;

/** Eases the jaw axis toward `target` by `dt` seconds. The axis has no direction, so it always takes the shorter way
 *  round modulo π (a pointer crossing the disc never spins the jaws half a turn). */
export function turnTo(angle: number, target: number, dt: number, rate = 5): number {
  let d = target - angle;
  d -= Math.PI * Math.round(d / Math.PI);
  return angle + d * (1 - Math.exp(-dt * rate));
}

/** One step of the load spring (slightly under-damped, so a press overshoots and settles like a real frame). */
export function loadStep(p: number, v: number, target: number, dt: number): [number, number] {
  v += (target - p) * 60 * dt;
  v *= Math.exp(-dt * 9);
  return [p + v * dt, v];
}

/** The fringe order at the centre of a disc loaded across a diameter: σ1 − σ2 = 8P / (πD), so N0 = 4PK / π. */
export const centreOrder = (load: number) => (4 / Math.PI) * load * K;

/** The axis as a whole number of degrees, 0..179 (the jaws read the same turned by half a turn). */
export const axisDeg = (angle: number) => ((Math.round((angle * 180) / Math.PI) % 180) + 180) % 180;

/** The hero's readout line: centre fringe order, load and the jaws' angle, padded so the digits do not jump. */
export function readout(load: number, angle: number): string {
  return `N₀ ${centreOrder(load).toFixed(2)}  ·  LOAD ${load.toFixed(2)} kN  ·  ${String(axisDeg(angle)).padStart(3, "0")}°`;
}

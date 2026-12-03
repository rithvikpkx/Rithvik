// Pinscreen's pure half: the hex grid of pins, their heights from a photo's brightness, the spring that raises,
// drops and dents them, each pin's tone under the lamp, and the packing the shader reads (meta.ts `pins()`).
// Lengths are in pin pitches: the portrait's disc is SPAN pitches across. No DOM, no GL (pins.test.ts).

export const SPAN = 30;
export const PCOL = SPAN + 1, PROW = 35; // pins per row (rows alternate half a pitch), rows that fit the disc
export const NPIN = PCOL * PROW;
export const NVEC = Math.ceil(NPIN / 8); // vec4s in `u_pin`: two pins a float, four floats a vec4
const ROW_H = 0.866;
const K = 190, DAMP = 15; // the spring a pin rides on
const DENT = SPAN * 0.13, CREEP = 0.8; // a fingertip's radius; how fast a pushed pin creeps back (per second)
const WAVE = SPAN * 2.1; // pitches per second: how fast a press spreads from the click
const LAMP_Z = SPAN * 0.34, RELIEF = 3.4;
/** How far a full-height pin's head may lean (pitches). The shader tests only a pixel's seven nearest pins, which
 *  holds while this stays under about 0.7. */
export const LEAN = 0.7;
/** The lamp's resting place, upper left of the disc. */
export const REST = { x: SPAN * 0.26, y: SPAN * 0.18 };

export type Pins = {
  x: Float32Array; y: Float32Array;
  /** The photo's height at each pin (0..1); 0 for pins outside the disc. */
  ht: Float32Array;
  h: Float32Array; vel: Float32Array; goal: Float32Array;
  /** When (ms) each pin is released to its new goal; 0 = not waiting. */
  due: Float64Array;
  /** How far a fingertip holds each pin in (0..1). */
  dent: Float32Array;
  tone: Float32Array;
  /** Neighbours left, right, up, down (a pin on the rim points at itself). */
  nb: Int32Array;
  /** 1 for pins on or near the disc; the rest never move. */
  live: Uint8Array;
};

/** Plants the pins and reads a height for each from `lum(u, v)` (brightness 0..1 at a point of the photo, 0..1 both
 *  ways): stretched to the photo's own range, then softened with its neighbours so the relief has no steps. */
export function makePins(lum: (u: number, v: number) => number): Pins {
  const p: Pins = {
    x: new Float32Array(NPIN), y: new Float32Array(NPIN), ht: new Float32Array(NPIN), h: new Float32Array(NPIN), vel: new Float32Array(NPIN),
    goal: new Float32Array(NPIN), due: new Float64Array(NPIN), dent: new Float32Array(NPIN), tone: new Float32Array(NPIN),
    nb: new Int32Array(NPIN * 4), live: new Uint8Array(NPIN),
  };
  const raw = new Float32Array(NPIN), mid = SPAN / 2;
  let lo = 1, hi = 0;
  for (let j = 0; j < PROW; j++) for (let i = 0; i < PCOL; i++) {
    const k = j * PCOL + i, x = i + (j & 1 ? 0.5 : 0), y = (j + 0.5) * ROW_H;
    p.x[k] = x; p.y[k] = y;
    p.live[k] = Math.hypot(x - mid, y - mid) <= mid + 0.8 ? 1 : 0; // a little past the round frame, which trims them
    if (!p.live[k]) continue;
    raw[k] = Math.max(0, Math.min(1, lum(Math.min(1, x / SPAN), Math.min(1, y / SPAN))));
    lo = Math.min(lo, raw[k]); hi = Math.max(hi, raw[k]);
  }
  const at = (j: number, i: number, k: number) => (j >= 0 && j < PROW && i >= 0 && i < PCOL && p.live[j * PCOL + i] ? j * PCOL + i : k);
  for (let j = 0; j < PROW; j++) for (let i = 0; i < PCOL; i++) {
    const k = j * PCOL + i;
    p.nb.set([at(j, i - 1, k), at(j, i + 1, k), at(j - 1, i, k), at(j + 1, i, k)], k * 4);
  }
  // a slight gamma lifts the mid-tones, so a face stands clear of dark hair when the backdrop is the brightest thing
  const span = Math.max(0.01, hi - lo), n = (k: number) => ((raw[k] - lo) / span) ** 0.8;
  for (let k = 0; k < NPIN; k++) {
    if (!p.live[k]) continue;
    p.ht[k] = 0.06 + 0.94 * (n(k) * 0.5 + (n(p.nb[k * 4]) + n(p.nb[k * 4 + 1]) + n(p.nb[k * 4 + 2]) + n(p.nb[k * 4 + 3])) * 0.125);
  }
  return p;
}

/** Starts a press (`on`) or a release as a wave from (ox, oy): each pin gets its new goal when the wave reaches it. */
export function wave(p: Pins, now: number, ox: number, oy: number) {
  for (let k = 0; k < NPIN; k++) if (p.live[k]) p.due[k] = now + 1 + (Math.hypot(p.x[k] - ox, p.y[k] - oy) / WAVE) * 1000;
}

/** Puts every pin at its final height at once (performance mode and reduced motion: no wave, no spring). */
export function settle(p: Pins, on: boolean) {
  for (let k = 0; k < NPIN; k++) { p.h[k] = p.goal[k] = on && p.live[k] ? p.ht[k] : 0; p.vel[k] = 0; p.due[k] = 0; p.dent[k] = 0; }
}

/** One time step: releases the pins the wave has reached, presses in those under the fingertip (they creep back
 *  like memory foam), and moves every pin on its spring. Returns true while anything is still moving. */
export function stepPins(p: Pins, now: number, dt: number, on: boolean, finger: { x: number; y: number } | null): boolean {
  let moving = false;
  for (let k = 0; k < NPIN; k++) {
    if (!p.live[k]) continue;
    if (p.due[k]) { if (now >= p.due[k]) { p.goal[k] = on ? p.ht[k] : 0; p.due[k] = 0; } else moving = true; }
    let d = p.dent[k];
    if (d > 0) d = Math.max(0, d - dt * CREEP);
    if (finger && on) {
      const dx = p.x[k] - finger.x, dy = p.y[k] - finger.y, d2 = dx * dx + dy * dy;
      if (d2 < DENT * DENT) { const f = 1 - Math.sqrt(d2) / DENT, t = f * f * (3 - 2 * f); if (t > d) d = t; }
    }
    p.dent[k] = d;
    const target = p.goal[k] * (1 - d * 0.94);
    let v = p.vel[k] + ((target - p.h[k]) * K - p.vel[k] * DAMP) * dt, h = p.h[k] + v * dt;
    if (h < 0) { h = 0; v = -v * 0.25; } // a dropped pin taps the plate
    if (Math.abs(target - h) > 0.0015 || Math.abs(v) > 0.004 || d > 0) moving = true; else { h = target; v = 0; }
    p.h[k] = h; p.vel[k] = v;
  }
  return moving;
}

/** Each pin's brightness under a lamp at (lx, ly): the relief's own normal from its neighbours' heights, a lambert
 *  term and a small glint, both stronger the taller the pin stands. */
export function tonePins(p: Pins, lx: number, ly: number) {
  for (let k = 0; k < NPIN; k++) {
    if (!p.live[k]) { p.tone[k] = 0; continue; }
    const h = p.h[k], gx = (p.h[p.nb[k * 4 + 1]] - p.h[p.nb[k * 4]]) * 0.5 * RELIEF, gy = (p.h[p.nb[k * 4 + 3]] - p.h[p.nb[k * 4 + 2]]) * 0.5 * RELIEF;
    const ni = 1 / Math.sqrt(gx * gx + gy * gy + 1), nx = -gx * ni, ny = -gy * ni, nz = ni;
    let ax = lx - p.x[k], ay = ly - p.y[k];
    const li = 1 / Math.sqrt(ax * ax + ay * ay + LAMP_Z * LAMP_Z);
    ax *= li; ay *= li;
    const az = LAMP_Z * li, diff = Math.max(0, nx * ax + ny * ay + nz * az);
    const hi = 1 / Math.sqrt(ax * ax + ay * ay + (az + 1) * (az + 1)); // half vector toward the viewer
    const s = Math.max(0, (nx * ax + ny * ay + nz * (az + 1)) * hi) ** 16;
    p.tone[k] = Math.min(1, 0.06 + 0.3 * h + 0.5 * diff * (0.35 + 0.65 * h) + 0.4 * s * (0.2 + 0.8 * h));
  }
}

/** Where the pins lean: away from the lamp, harder the further it is from the centre (the lamp is also the eye). */
export function lean(lx: number, ly: number): [number, number] {
  const c = (v: number) => Math.max(-1, Math.min(1, (SPAN / 2 - v) / (SPAN * 0.7))) * LEAN;
  return [c(lx), c(ly)];
}

/** Packs heights and tones for the shader: 6 bits each per pin (h + 64 * tone), two pins to a float (the second
 *  times 4096), so every value is an integer under 2^24 and survives a float uniform exactly. */
export function packPins(p: Pins, out: Float32Array) {
  const q = (v: number) => Math.max(0, Math.min(63, Math.round(v * 63)));
  for (let k = 0; k < NPIN; k += 2) {
    const a = q(p.h[k]) + 64 * q(p.tone[k]), b = k + 1 < NPIN ? q(p.h[k + 1]) + 64 * q(p.tone[k + 1]) : 0;
    out[k >> 1] = a + 4096 * b;
  }
}

/** Reads one pin back out of a packed buffer, exactly as the shader does (for the tests). */
export function unpack(buf: Float32Array, k: number): { h: number; tone: number } {
  const f = buf[k >> 1], v = k & 1 ? Math.floor(f / 4096) : f % 4096;
  return { h: (v % 64) / 63, tone: Math.floor(v / 64) / 63 };
}

/** Brightness (0..1) at (u, v) of a square RGBA image `size` px across, nearest pixel. */
export function sampler(rgba: Uint8ClampedArray | Uint8Array, size: number): (u: number, v: number) => number {
  return (u, v) => {
    const x = Math.max(0, Math.min(size - 1, Math.floor(u * size))), y = Math.max(0, Math.min(size - 1, Math.floor(v * size))), o = (y * size + x) * 4;
    return (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255;
  };
}

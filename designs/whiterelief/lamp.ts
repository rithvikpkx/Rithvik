// White Relief's lamp and panel geometry, kept pure so it can be tested (lamp.test.ts). Everything is in the hero's
// own CSS px, y down, the same space the shader works in.

export type Vec3 = [number, number, number];
export type Rect = { left: number; top: number; width: number; height: number };

/** The lamp's height over the plaster for a hero of this size: low, so it rakes across the relief. */
export const lampHeight = (w: number, h: number) => Math.max(150, Math.min(w, h) * 0.27);

/** Where the lamp rests when nobody is near: high on the right, so shadows fall down and to the left. */
export function restLamp(w: number, h: number): Vec3 {
  return [w * 0.88, h * 0.14, lampHeight(w, h)];
}

/** Where the lamp starts its first-view sweep: low past the right edge, so the relief rises out of the plaster. */
export function introLamp(w: number, h: number): Vec3 {
  return [w * 1.08, h * 0.7, lampHeight(w, h) * 0.55];
}

/** The relief's depth for a hero of this size (CSS px): deeper on a big screen, never a hairline on a phone. */
export const reliefDepth = (w: number, h: number) => Math.max(9, Math.min(22, Math.min(w, h) * 0.024));

/** The carved panel inside the hero: a margin all round, and its top kept clear of the header bar. */
export function panel(w: number, h: number, head: number): [number, number, number, number] {
  const g = Math.max(8, Math.min(22, w * 0.014));
  return [g, head + Math.max(4, g * 0.4), w - g, h - g];
}

/** A box (relative to the hero) as the shader's centre + half-size, grown by `pad` so the relief stays clear of it. */
export function keepBox(r: Rect, host: Rect, pad: number): [number, number, number, number] {
  return [r.left - host.left + r.width / 2, r.top - host.top + r.height / 2, r.width / 2 + pad, r.height / 2 + pad];
}

/** One easing step of the lamp toward its target, frame-rate independent; returns the new lamp and whether it is
 *  still travelling (more than a third of a pixel from the target). */
export function easeLamp(l: Vec3, t: Vec3, dt: number, rate: number): [Vec3, boolean] {
  const k = 1 - Math.exp(-dt * rate);
  const n: Vec3 = [l[0] + (t[0] - l[0]) * k, l[1] + (t[1] - l[1]) * k, l[2] + (t[2] - l[2]) * k];
  const far = Math.abs(t[0] - n[0]) + Math.abs(t[1] - n[1]) + Math.abs(t[2] - n[2]) > 0.33;
  return [far ? n : [t[0], t[1], t[2]], far];
}

/** The direction from a point toward the lamp, flattened to the page and normalised (for the CSS relief on the name);
 *  straight up when the lamp is right overhead. */
export function lightDir(px: number, py: number, l: Vec3): [number, number] {
  const dx = l[0] - px, dy = l[1] - py, d = Math.hypot(dx, dy);
  return d < 1e-3 ? [0, -1] : [dx / d, dy / d];
}

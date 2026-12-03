/** Pure geometry for the Portal (components/site/fx/portal): the RK arch that opens at the Recruiter mode link and
 *  grows until it swallows the page. One progress value p (0-1) drives everything; all sizes are viewport px. */

export type Rect = { x: number; y: number; w: number; h: number };
export type Arch = Rect & { rt: number; rb: number };

/** Clamps v into [a, b]. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** Linear interpolation. */
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Cubic ease in-out: the arch gathers, leaps, and lands softly on the screen edges. */
export const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Cubic ease out. */
export const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
/** An overshooting ease (the arch pops up out of the link and settles). */
export const outBack = (t: number) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/** Phases of the trip, as fractions of p: the arch pops up out of the link, holds a beat, squeezes, then leaps. */
export const POP = 0.22, HOLD = 0.3, SQUEEZE = 0.38;

/** The arch's resting box: a tall doorway (width 0.62 of its height) standing on the link, centred on `cx`. */
export function restArch(cx: number, bottom: number, vh: number): Rect {
  const h = clamp(vh * 0.26, 120, 230), w = h * 0.62;
  return { x: cx - w / 2, y: bottom - h, w, h };
}

/** The arch at progress p: it grows from the link (pop), squeezes a touch before the leap, then runs out past the
 *  viewport's edges; its top stays a full semicircle while it grows and squares off only at the end, so the last
 *  frame is the whole screen. `pad` is how far past the edges it ends. */
export function archAt(p: number, m: Rect, W: number, H: number, pad = 16): Arch {
  const pop = outBack(clamp(p / POP, 0, 1));
  const squeeze = p > HOLD && p < SQUEEZE ? -0.05 * Math.sin(((p - HOLD) / (SQUEEZE - HOLD)) * Math.PI) : 0;
  const e = p <= SQUEEZE ? 0 : inOut((p - SQUEEZE) / (1 - SQUEEZE));
  const g = Math.max(0.0001, pop * (1 + squeeze)); // grow from the link's foot, not its middle
  const w0 = m.w * g, h0 = m.h * g, x0 = m.x + (m.w - w0) / 2, y0 = m.y + m.h - h0;
  const x = lerp(x0, -pad, e), y = lerp(y0, -pad, e), w = lerp(w0, W + 2 * pad, e), h = lerp(h0, H + 2 * pad, e);
  const flat = clamp((e - 0.55) / 0.45, 0, 1), sm = flat * flat * (3 - 2 * flat);
  return { x, y, w, h, rt: (w / 2) * (1 - sm), rb: lerp(w0 * 0.07, 0, e) };
}

/** The clip-path inset() that cuts the arch out of a full-viewport layer. */
export function archInset(a: Arch, W: number, H: number): string {
  const f = (v: number) => v.toFixed(2);
  return `inset(${f(a.y)}px ${f(W - a.x - a.w)}px ${f(H - a.y - a.h)}px ${f(a.x)}px round ${f(a.rt)}px ${f(a.rt)}px ${f(a.rb)}px ${f(a.rb)}px)`;
}

/** The page seen through the arch: a tilted miniature centred in the window that straightens and lands at full size
 *  as the arch opens. Returns its scale, offset (px from the viewport centre) and tilt (degrees). */
export function innerAt(p: number, a: Arch, m: Rect, W: number, H: number): { s: number; tx: number; ty: number; ry: number; rx: number } {
  const e = outCubic(clamp((p - SQUEEZE) / (1 - SQUEEZE), 0, 1));
  const s0 = Math.max((1.25 * m.h) / H, (1.25 * m.w) / W);
  const s = lerp(s0, 1, e);
  const fx = 0.5, fy = 0.36; // the point of the page (its name) that sits in the middle of the window while it is small
  return {
    s,
    tx: (a.x + a.w / 2 - W / 2 - (fx - 0.5) * W * s) * (1 - e),
    ty: (a.y + a.h * 0.46 - H / 2 - (fy - 0.5) * H * s) * (1 - e),
    ry: lerp(-14, 0, e),
    rx: lerp(4, 0, e),
  };
}

/** How far the R and K have parted (0-1) as the arch opens: they slide apart like doors and fade into the frame. */
export const partAt = (p: number) => { const t = clamp((p - SQUEEZE) / 0.4, 0, 1); return t * t * (3 - 2 * t); };

/** The page behind zooms toward the arch as you walk at it (scale about the arch's foot). */
export const zoomAt = (p: number) => { const t = clamp((p - SQUEEZE) / (1 - SQUEEZE), 0, 1); return 1 + t * t * t * 0.9; };

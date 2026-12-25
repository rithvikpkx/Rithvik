/** Where windows go so the ones RAG is using can all be seen. Pure geometry in viewport pixels. */
import type { Rect } from "../agent/visible.ts";

export type Spot = { left: number; top: number; width: number; height: number };
const over = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** A place for a window of `w` x `h` inside `area` that covers none of `keep`, nearest to where it is now; null when
 *  there isn't one at that size. */
export function freeSpot(area: Rect, keep: Rect[], w: number, h: number, at: { left: number; top: number }, gap = 12): Spot | null {
  const xs = [at.left, area.left, area.right - w, ...keep.flatMap((k) => [k.right + gap, k.left - gap - w])];
  const ys = [at.top, area.top, area.bottom - h, ...keep.flatMap((k) => [k.bottom + gap, k.top - gap - h])];
  let best: Spot | null = null, d = Infinity;
  for (const left of xs) for (const top of ys) {
    if (left < area.left || top < area.top || left + w > area.right || top + h > area.bottom) continue;
    if (keep.some((k) => over({ left, top, right: left + w, bottom: top + h }, k) > 0)) continue;
    const e = Math.hypot(left - at.left, top - at.top);
    if (e < d) { d = e; best = { left, top, width: w, height: h }; }
  }
  return best;
}
/** `n` equal columns across `area` (at most three; a narrower screen than `min` per column gets null). */
export function columns(area: Rect, n: number, gap = 12, min = 320): Spot[] | null {
  const w = (area.right - area.left - gap * (n - 1)) / n;
  if (n < 1 || n > 3 || w < min) return null;
  return Array.from({ length: n }, (_, i) => ({ left: Math.round(area.left + i * (w + gap)), top: area.top, width: Math.floor(w), height: area.bottom - area.top }));
}

"use client";
/** Paints a lib/pixel.ts figure on a canvas: crisp squares at any width, a quick flip when squares change, and a tooltip
 *  by pointer or arrow keys. Plus the two small moving marks (the brief's wave, the status page's ouroboros). */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { COLORS, edges, grid, markCells, MARK_SIZE, TONE, type Pixels, type Tip } from "@/lib/pixel";

const noop = () => () => {};
/** True when nothing should move: reduced motion or the site's performance mode. */
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

const PHONE = "(max-width: 820px)"; // keep in step with admin.css
const onPhone = (f: () => void) => { const m = matchMedia(PHONE); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
/** Whether the dashboard is in its phone layout (false while server-rendering). */
export const usePhone = () => useSyncExternalStore(onPhone, () => matchMedia(PHONE).matches, () => false);

type Props = Pixels & {
  label: string; /** widest a square may get, in px */ max?: number;
  /** how many squares away from a tip still shows it (the map's single squares are hard to hit) */ near?: number;
  /** swap squares at once instead of flipping them over (for figures that animate themselves) */ instant?: boolean;
  onPick?: (col: number, row: number) => void; children?: ReactNode;
};

export default function Px({ cols, rows, cells, tips, col, label, max, near = 0, instant, onPick, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(""); // the squares on screen, so a change flips only what differs
  const hover = useRef<[number, number] | null>(null);
  const at = useRef<[number, number] | null>(null); // the square the arrow keys are on
  const [tip, setTip] = useState<{ x: number; y: number; t: Tip } | null>(null);

  /** Draws `to`; while `t` < 1 the squares not yet reached by the sweep still show `from`. */
  const paint = useCallback((to: string, from = to, t = 1) => {
    const cv = canvas.current, g = cv?.getContext("2d");
    if (!cv || !g || !cv.width) return;
    const { x, y, gap } = edges(cols, rows, cv.width, Math.min(3, devicePixelRatio || 1)), h = hover.current;
    g.clearRect(0, 0, cv.width, cv.height);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const v = t < 1 && t < (c / cols) * 0.62 + (((k * 7919) % 97) / 97) * 0.36 ? from[k] ?? TONE.empty : to[k];
      if (v === "." || v === undefined) continue;
      const lit = h && c === h[0] && (col || r === h[1]);
      g.fillStyle = COLORS[+(!lit ? v : !col ? TONE.white : v === TONE.empty ? TONE.faint : v >= TONE.lime ? v : TONE.white)];
      g.fillRect(x[c], y[r], x[c + 1] - x[c] - gap, y[r + 1] - y[r] - gap);
    }
  }, [cols, rows, col]);

  useEffect(() => {
    const from = shown.current;
    shown.current = cells;
    if (instant || from === cells || calm()) { paint(cells); return; }
    const t0 = performance.now();
    let raf = 0;
    const step = (n: number) => { const t = Math.min(1, (n - t0) / 650); paint(cells, from, t); if (t < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); paint(cells); };
  }, [cells, instant, paint]);

  useEffect(() => {
    const cv = canvas.current!;
    const ro = new ResizeObserver(() => {
      const d = Math.min(3, devicePixelRatio || 1), w = Math.round(cv.clientWidth * d);
      if (!w || w === cv.width) return;
      const e = edges(cols, rows, w, d);
      cv.width = w; cv.height = e.y[rows] - e.gap;
      paint(shown.current);
    });
    ro.observe(cv);
    return () => ro.disconnect();
  }, [cols, rows, paint]);

  /** Points at a square (or the nearest one with a tip within `near`), or at nothing. */
  const point = (c: number, r: number) => {
    let key = col ? c : r * cols + c;
    if (near && !tips?.[key]) {
      let best = (near + 0.5) ** 2;
      for (const k of Object.keys(tips ?? {})) { const x = +k % cols, y = Math.floor(+k / cols), d = (x - c) ** 2 + (y - r) ** 2; if (d < best) { best = d; key = +k; } }
    }
    const t = tips?.[key];
    if (t && !col) { c = key % cols; r = Math.floor(key / cols); }
    hover.current = t ? [c, r] : null;
    paint(shown.current);
    const b = canvas.current!.getBoundingClientRect();
    setTip(t ? { x: b.left + ((c + 0.5) / cols) * b.width, y: b.top + (col ? 0 : (r / rows) * b.height), t } : null);
  };
  const leave = () => { hover.current = null; at.current = null; paint(shown.current); setTip(null); };
  const cellAt = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = canvas.current!.getBoundingClientRect(), clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));
    return [clamp((e.clientX - b.left) / b.width, cols), clamp((e.clientY - b.top) / b.height, rows)];
  };
  /** Arrow keys step to the next square that has something to say in that direction; Enter picks it. */
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && at.current && onPick) { onPick(...at.current); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation(); // the lists listen for arrows too
    const keys = Object.keys(tips ?? {}).map(Number).map((k): [number, number] => (col ? [k, 0] : [k % cols, Math.floor(k / cols)]));
    const from = at.current;
    const ahead = from ? keys.filter(([c, r]) => (d[0] ? (c - from[0]) * d[0] > 0 : (r - from[1]) * d[1] > 0)) : keys;
    const cost = ([c, r]: [number, number]) => (from ? Math.abs(c - from[0]) * (d[0] ? 1 : 4) + Math.abs(r - from[1]) * (d[1] ? 1 : 4) : -c);
    const next = ahead.sort((a, b) => cost(a) - cost(b))[0];
    if (next) { at.current = next; point(...next); }
  };

  const live = !!tips && Object.keys(tips).length > 0;
  return (
    <div className="px" style={{ maxWidth: max ? cols * max : undefined }}>
      <canvas ref={canvas} role="img" aria-label={label} aria-hidden={label ? undefined : true} style={{ aspectRatio: `${cols} / ${rows}`, cursor: onPick ? "pointer" : undefined }}
        tabIndex={live ? 0 : undefined} onPointerMove={live ? (e) => point(...cellAt(e)) : undefined} onPointerLeave={live ? leave : undefined}
        onBlur={live ? leave : undefined} onKeyDown={live ? onKey : undefined} onClick={onPick ? (e) => onPick(...cellAt(e)) : undefined} />
      {children}
      {tip && <span className="px-tip" role="status" style={{ left: `clamp(90px, ${tip.x}px, calc(100vw - 90px))`, top: tip.y }}><b>{tip.t[0]}</b> {tip.t[1]}</span>}
    </div>
  );
}

/** Counts up every `ms` while the tab is visible; holds at 0 when things should be calm. */
function useFrames(ms: number): number {
  const [n, setN] = useState(0);
  const still = useSyncExternalStore(noop, calm, () => true);
  useEffect(() => {
    if (still) return;
    const id = setInterval(() => { if (!document.hidden) setN((x) => x + 1); }, ms);
    return () => clearInterval(id);
  }, [ms, still]);
  return n;
}

/** The brief's three-row wave. `busy` runs it faster while the model writes. */
export function Wave({ busy, cols = 22 }: { busy?: boolean; cols?: number }) {
  const n = useFrames(busy ? 80 : 260);
  return <Px label="" instant cols={cols} rows={3} cells={grid(cols, 3, (c, r) => (r !== Math.round(1 + Math.sin(c * 0.55 - n * 0.35) * 1.1) ? TONE.empty : (c + n) % 7 === 0 ? TONE.lime : c % 2 ? TONE.mid : TONE.low))} />;
}

/** The ouroboros in squares with a light running round it: lime when the site is up, orange when it is not, at rest
 *  when nobody knows. */
export function StatusMark({ tone }: { tone: "good" | "bad" | "none" }) {
  const n = useFrames(60);
  return <Px label="" instant cols={MARK_SIZE} rows={MARK_SIZE} cells={markCells(tone === "none" ? null : (n * 0.012) % 1, tone === "bad" ? TONE.orange : TONE.lime)} />;
}

/** The deck's level meter: bounces while a song plays. Decorative, not a reading of the audio. */
export function Meter({ on }: { on: boolean }) {
  const n = useFrames(130);
  return <Px label="" instant cols={14} rows={6} cells={grid(14, 6, (c, r) => {
    const h = on ? 1 + Math.floor(5.9 * Math.abs(Math.sin(n * 0.7 + c * 1.3) * Math.cos(n * 0.31 + c * 0.6))) : 1;
    return 6 - r > h ? TONE.empty : on && 6 - r === h ? TONE.lime : TONE.mid;
  })} />;
}

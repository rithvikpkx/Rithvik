"use client";
import { useEffect, useMemo, useRef } from "react";
import { COLORS, edges, HOME, MAP_COLS, MAP_ROWS, mapCell, mapGrid, TONE, trail, type Place } from "@/lib/pixel";
import Px, { calm, usePhone } from "./Px";

const TAIL = 11;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
const LIME = rgb(COLORS[+TONE.lime]), TEAL = rgb(COLORS[+TONE.teal]);

/** The world in grey squares with one solid square per place. With `trails`, visits run home to West Lafayette as fading
 *  tails on a second canvas, so the land underneath never changes. `ping` sends one from a place now. Drawing stops
 *  off screen, in a hidden tab, under reduced motion and in performance mode. */
export default function PixelMap({ places, home = true, trails = true, ping, label }: { places: Place[]; home?: boolean; trails?: boolean; ping?: { place: Place; n: number } | null; label?: string }) {
  const over = useRef<HTMLCanvasElement>(null);
  const runs = useRef<{ path: [number, number][]; head: number; c: string }[]>([]);
  const phone = usePhone();
  const figure = useMemo(() => mapGrid(places, home, phone), [places, home, phone]);
  const send = (p: Place) => { runs.current.push({ path: trail(mapCell(p.lat, p.lng), mapCell(...HOME)), head: 0, c: p.today ? LIME : TEAL }); };

  useEffect(() => { if (ping && !calm()) send(ping.place); }, [ping]);

  useEffect(() => {
    const cv = over.current, g = cv?.getContext("2d");
    if (!trails || !cv || !g || !places.length || calm()) return;
    let raf = 0, last = 0, next = 0, i = 0, seen = false;
    const step = (n: number) => {
      raf = requestAnimationFrame(step);
      if (n - last < 33) return; // 30 steps a second is plenty for squares
      last = n;
      if (n > next && runs.current.length < 4) { send(places[(i++ * 5 + 1) % places.length]); next = n + 1500; }
      const d = Math.min(3, devicePixelRatio || 1), w = Math.round(cv.clientWidth * d);
      if (!w) return;
      const e = edges(MAP_COLS, MAP_ROWS, w, d);
      if (cv.width !== w) { cv.width = w; cv.height = e.y[MAP_ROWS] - e.gap; }
      g.clearRect(0, 0, cv.width, cv.height);
      for (const r of runs.current) {
        r.head += 0.8;
        for (let k = 0; k < TAIL; k++) {
          const c = r.path[Math.floor(r.head) - k];
          if (!c) continue;
          g.fillStyle = `rgba(${r.c},${(1 - k / TAIL) * 0.9})`;
          g.fillRect(e.x[c[0]], e.y[c[1]], e.x[c[0] + 1] - e.x[c[0]] - e.gap, e.y[c[1] + 1] - e.y[c[1]] - e.gap);
        }
      }
      runs.current = runs.current.filter((r) => r.head < r.path.length + TAIL);
    };
    const io = new IntersectionObserver(([x]) => {
      if (x.isIntersecting === seen) return;
      seen = x.isIntersecting;
      cancelAnimationFrame(raf);
      if (seen) raf = requestAnimationFrame(step);
    });
    io.observe(cv);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [places, trails]);

  return (
    <Px {...figure} near={2} label={label ?? `Visitors by place: ${places.slice(0, 12).map((p) => `${p.label} ${p.value}`).join(", ") || "none yet"}`}>
      <canvas ref={over} className="px-over" aria-hidden="true" style={{ aspectRatio: `${MAP_COLS} / ${MAP_ROWS}` }} />
    </Px>
  );
}

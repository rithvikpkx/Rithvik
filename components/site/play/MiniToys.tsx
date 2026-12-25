import type { CSSProperties } from "react";
import { binom, miniRuns } from "@/lib/play/galton";
import { STROKES, prng, sampleStrokes } from "@/lib/play/morph";

/* Live miniatures for the Play field (components/site/play/PlayField.tsx): pure CSS animation over SVG, paused off
 * screen with the rest of the field and resting on a designed still under lite / reduced motion (playfield.css). */

// ---- Galton Board: a peg triangle over seven bins already heaped into a bell, with balls zig-zagging down
const ROWS = 6, DX = 12, PEG_Y = 26, ROW_DY = 9, BIN_TOP = 84, FLOOR = 116, BALL = 2.3;
const pegX = (r: number, j: number) => 50 + (j - r / 2) * DX;
const binX = (j: number) => 50 + (j - ROWS / 2) * DX;
// the heap: about 24 balls in the binomial's proportions, two abreast per bin
const HEAP = Array.from({ length: ROWS + 1 }, (_, j) => Math.max(1, Math.round(binom(j, 0.5, ROWS) * 24)));
const HEAP_BALLS = HEAP.flatMap((n, j) => Array.from({ length: n }, (_, c) => [binX(j) + (c % 2 ? 1.3 : -1.3) * BALL, FLOOR - BALL - Math.floor(c / 2) * BALL * 1.9] as const));
// each falling ball's waypoints: the hopper, its peg in every row, the bin's mouth, the top of that bin's heap
const RUNS = miniRuns(7, ROWS, 5).map((path, i) => {
  const st: Record<string, string> = { animationDelay: `${-i * 0.62}s` };
  st["--x0"] = "50px"; st["--x1"] = `${pegX(0, 0)}px`; // out of the hopper onto the top peg
  for (let r = 0; r < ROWS - 1; r++) st[`--x${r + 2}`] = `${pegX(r + 1, path[r]).toFixed(1)}px`; // each bounce lands on a peg of the next row
  const bin = path[ROWS - 1];
  st["--x7"] = `${binX(bin).toFixed(1)}px`;
  st["--y7"] = `${(FLOOR - BALL * 2 - Math.ceil(HEAP[bin] / 2) * BALL * 1.9).toFixed(1)}px`;
  return st as CSSProperties;
});

/** The Galton Board tile. */
export function GaltonMini() {
  return (
    <span className="pf-shape">
      <svg viewBox="0 0 100 123" aria-hidden="true">
        <path className="pf-gt-funnel" d="M22 6 L46 18 M78 6 L54 18" />
        {Array.from({ length: ROWS }, (_, r) => Array.from({ length: r + 1 }, (_, j) => <circle key={`${r}-${j}`} className="pf-gt-peg" cx={pegX(r, j)} cy={PEG_Y + r * ROW_DY} r="1.6" />))}
        {Array.from({ length: ROWS + 2 }, (_, i) => <line key={i} className="pf-gt-bin" x1={50 + (i - (ROWS + 1) / 2) * DX} x2={50 + (i - (ROWS + 1) / 2) * DX} y1={BIN_TOP} y2={FLOOR} />)}
        <line className="pf-gt-floor" x1="6" x2="94" y1={FLOOR + 0.6} y2={FLOOR + 0.6} />
        {HEAP_BALLS.map(([x, y], i) => <circle key={i} className="pf-gt-ball" cx={x} cy={y} r={BALL} />)}
        {RUNS.map((st, i) => <circle key={`f${i}`} className="pf-gt-ball pf-gt-fall" r={BALL} style={st} />)}
      </svg>
    </span>
  );
}

// ---- Particle Morph: dots on a dark plinth that hold RK, scatter, and regroup as a chip, a lambda and a frame
const DOTS = 72;
const SHAPES = STROKES.map((f) => sampleStrokes(f, DOTS));
const MORPH = (() => {
  const r = prng(9);
  return Array.from({ length: DOTS }, (_, i) => {
    const st: Record<string, string> = {};
    SHAPES.forEach((pts, k) => { st[`--x${k}`] = `${(50 + pts[i][0] * 27).toFixed(1)}px`; st[`--y${k}`] = `${(38 + pts[i][1] * 27).toFixed(1)}px`; });
    const a = r() * Math.PI * 2, d = 18 + r() * 30;
    st["--sx"] = `${(50 + Math.cos(a) * d * 1.3).toFixed(1)}px`; st["--sy"] = `${(36 + Math.sin(a) * d * 0.8).toFixed(1)}px`;
    st.animationDelay = `${-((1 - (SHAPES[0][i][1] + 1) / 2) * 0.45 + r() * 0.12).toFixed(2)}s`; // the bottom of each form lands first
    return st as CSSProperties;
  });
})();

/** The Particle Morph tile. */
export function MorphMini() {
  return (
    <span className="pf-shape">
      <svg viewBox="0 0 100 85" aria-hidden="true">
        <ellipse className="pf-mo-top" cx="50" cy="72" rx="22" ry="3.4" />
        <path className="pf-mo-plinth" d="M28 72 L28 85 L72 85 L72 72 Z" />
        {MORPH.map((st, i) => <rect key={i} className={`pf-mo-dot${i % 9 === 0 ? " a" : ""}`} x="-0.75" y="-0.75" width="1.5" height="1.5" style={st} />)}
      </svg>
    </span>
  );
}

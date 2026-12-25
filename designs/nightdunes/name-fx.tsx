"use client";
import { useCallback, useRef } from "react";
import KineticName, { type Frame } from "@/components/site/kinetic/KineticName";
import { bend, lean, swirlFor } from "./flow";
import "./fx.css";

const VARS = ["--bx", "--by", "--br", "--bk"];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Night Dunes: Bent Letters. The name is lettered in cream and extruded like a sign painter's block shade (a stack of
 *  text-shadows in fx.css). A desert wind (a divergence-free flow field, flow.ts) bends the letters along the line
 *  while the pointer is near, the pointer stirs a vortex into it that turns the way it moves, and the block shade
 *  leans away from the pointer as if the eye followed it. The letters stay real text; at rest each one holds a small
 *  hand-set tilt and nothing runs. */
export default function NightDunesName({ first, last }: { first: string; last: string }) {
  // the vortex and the lean are eased between frames: where the pointer last was, how hard it turns, when we last drew
  const s = useRef({ swirl: 0, px: 0, py: 0, lx: 0, ly: 0, last: 0 });

  /** Every live frame: the wind's strength is the most excited letter's energy, so it dies away as the name calms. */
  const frame = useCallback<Frame>((root, ls, els, p, now, fs) => {
    const st = s.current, o = ls[0];
    if (!o) return;
    const dt = st.last ? Math.min(0.05, (now - st.last) / 1000) : 1 / 60, k = 1 - Math.exp(-dt * 5);
    st.last = now;
    let amp = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of ls) { amp = Math.max(amp, l.k); x0 = Math.min(x0, l.cx); x1 = Math.max(x1, l.cx); y0 = Math.min(y0, l.cy); y1 = Math.max(y1, l.cy); }
    amp = Math.min(1, amp * 1.3);
    if (p) {
      st.px = (p.x - o.cx) / fs; st.py = (p.y - o.cy) / fs;
      st.swirl += (swirlFor(p.vx, Math.hypot(p.vx, p.vy), st.swirl) - st.swirl) * k;
      // where the pointer is across the name, -1..1 from its centre: the block shade leans the other way
      st.lx += (clamp((p.x - (x0 + x1) / 2) / Math.max(1, (x1 - x0) / 2), -1, 1) - st.lx) * k;
      st.ly += (clamp((p.y - (y0 + y1) / 2) / Math.max(fs, (y1 - y0) / 2), -1, 1) - st.ly) * k;
    } else { st.swirl *= 1 - k; st.lx *= 1 - k; st.ly *= 1 - k; } // the eddy and the lean die away where the pointer left them
    const ptr = Math.abs(st.swirl) > 0.004 ? { x: st.px, y: st.py, swirl: st.swirl } : null;
    const t = (now / 1000) * 0.55;
    for (let i = 0; i < els.length; i++) {
      const l = ls[i], b = bend(i, (l.cx - o.cx) / fs, (l.cy - o.cy) / fs, t, amp, ptr), es = els[i].style;
      es.setProperty("--bx", `${b.x.toFixed(4)}em`);
      es.setProperty("--by", `${b.y.toFixed(4)}em`);
      es.setProperty("--br", `${b.rot.toFixed(2)}deg`);
      es.setProperty("--bk", `${b.skew.toFixed(2)}deg`);
    }
    const [ex, ey] = lean(st.lx, st.ly, amp);
    root.style.setProperty("--ex", `${ex.toFixed(4)}em`);
    root.style.setProperty("--ey", `${ey.toFixed(4)}em`);
  }, []);

  /** Still again: hand every letter back to its CSS rest pose (the same formula, so nothing jumps). */
  const rest = useCallback((root: HTMLElement, els: HTMLElement[]) => {
    for (const el of els) for (const v of VARS) el.style.removeProperty(v);
    root.style.removeProperty("--ex"); root.style.removeProperty("--ey");
    Object.assign(s.current, { swirl: 0, lx: 0, ly: 0, last: 0 });
  }, []);

  return <KineticName first={first} last={last} look="nightdunes" feel={{ radius: 2.4, push: 0.02, drag: 0.05, attack: 5, release: 1.3, stiff: 120, damp: 16 }} frame={frame} rest={rest} />;
}

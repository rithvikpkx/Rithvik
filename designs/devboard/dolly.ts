// The Dolly's stage: the pinned screen between the hero and the first section. It holds a handful of DOM planes (the
// headlines, a few stray vias, the RK chip) and draws them for a camera depth with transforms only: no canvas, no
// loop of its own. motion.ts calls `draw` from its scroll frame (and from its pointer frame, for the lean); the
// maths is depth.ts.
import { ARRIVE, FACT_Z, camera, chip, factAt, plane, squeeze, sstep } from "./depth.ts";

type Item = { el: HTMLElement; x: number; y: number; z: number; vis: boolean; o: number; b: number };

export type Dolly = {
  /** Draws the stage at progress `p` (0..1), centred on (`cx`, `cy`) in stage px, the camera leaning by (`lx`, `ly`)
   *  (-1..1 each way). */
  draw: (p: number, cx: number, cy: number, lx: number, ly: number) => void;
  /** Hands every plane back to the stylesheet (the calm layout). */
  reset: () => void;
};

/** Wires the stage's planes. `soft` turns on the focus blur (fine pointers on a roomy screen only: a filter per
 *  plane is too dear on a phone). */
export function mountDolly(stage: HTMLElement, soft: () => boolean): Dolly {
  const facts = Array.from(stage.querySelectorAll<HTMLElement>(".db-fact"));
  const motes = Array.from(stage.querySelectorAll<HTMLElement>(".db-mote"));
  const chipEl = stage.querySelector<HTMLElement>(".db-chip"), lid = stage.querySelector<HTMLElement>(".db-dolly-lid");
  const items: Item[] = facts.map((el, i) => ({ el, x: 0, y: 0, z: FACT_Z[i % FACT_Z.length] + Math.floor(i / FACT_Z.length) * 0.6, vis: true, o: -1, b: -1 }));
  // stray vias at fixed places between the headlines: they give the parallax away
  const strays: Item[] = motes.map((el, i) => {
    const a = i * 2.399963, r = 0.22 + 0.5 * ((i * 0.618034) % 1); // a golden-angle scatter: even, never a row
    return { el, x: Math.cos(a) * r * 1.5, y: Math.sin(a) * r * 0.8, z: 0.9 + ((i * 0.754877) % 1) * 3.6, vis: true, o: -1, b: -1 };
  });
  let lidO = -1, chipVis = true;

  /** Shows or hides a plane; a hidden one is skipped by the compositor entirely. */
  const show = (it: Item, vis: boolean) => { if (vis !== it.vis) { it.vis = vis; it.el.style.visibility = vis ? "visible" : "hidden"; } };

  return {
    draw(p, cx, cy, lx, ly) {
      const w = stage.clientWidth, h = stage.clientHeight, cam = camera(p), kx = squeeze(w, h), blurry = soft();
      const ox = cx - w / 2, oy = cy - h / 2; // the chip's centre, from the stage's
      const leanX = lx * 0.05, leanY = ly * 0.035;
      const fade = 1 - sstep(0.58, 0.7, p); // everything but the chip is gone before the lid floods in
      items.forEach((it, i) => {
        const pl = plane(it.z, cam, h), [fx, fy] = factAt(i, kx);
        const o = pl.o * fade;
        show(it, o > 0.01);
        if (!it.vis) return;
        it.el.style.transform = `translate(-50%, -50%) translate(${(ox + (fx - leanX) * pl.s * h).toFixed(1)}px, ${(oy + (fy - leanY) * pl.s * h).toFixed(1)}px) scale(${pl.s.toFixed(4)})`;
        if (Math.abs(o - it.o) > 0.004) { it.o = o; it.el.style.opacity = o.toFixed(3); }
        const b = blurry ? pl.blur : 0;
        if (b !== it.b) { it.b = b; it.el.style.filter = b > 0.2 ? `blur(${b}px)` : "none"; }
      });
      for (const it of strays) {
        const d = it.z - cam, o = sstep(0.1, 0.3, d) * (1 - sstep(2.6, 4.4, d)) * 0.8 * fade;
        show(it, d > 0.08 && o > 0.01);
        if (!it.vis) continue;
        const s = 1 / d;
        it.el.style.transform = `translate(-50%, -50%) translate(${(ox + (it.x * kx - leanX) * s * h).toFixed(1)}px, ${(oy + (it.y - leanY) * s * h).toFixed(1)}px) scale(${s.toFixed(3)})`;
        if (Math.abs(o - it.o) > 0.01) { it.o = o; it.el.style.opacity = o.toFixed(2); }
      }
      const c = chip(p), seen = p < ARRIVE + 0.01; // past that the lid has flooded the screen and stands in for the chip
      if (chipEl && seen !== chipVis) { chipVis = seen; chipEl.style.visibility = seen ? "visible" : "hidden"; }
      if (chipEl && seen) {
        // the chip sits on the camera's axis, so it barely leans; it is a little dim while still far down the board
        chipEl.style.transform = `translate(-50%, -50%) translate(${(ox - leanX * 0.3 * c.s * h).toFixed(1)}px, ${(oy - leanY * 0.3 * c.s * h).toFixed(1)}px) scale(${c.s.toFixed(4)})`;
        chipEl.style.opacity = (0.6 + 0.4 * sstep(0.23, 0.7, c.s)).toFixed(3);
      }
      if (lid && Math.abs(c.lid - lidO) > 0.004) { lidO = c.lid; lid.style.opacity = c.lid.toFixed(3); }
    },
    reset() {
      for (const it of [...items, ...strays]) { it.vis = true; it.o = it.b = -1; for (const k of ["transform", "opacity", "filter", "visibility"]) it.el.style.removeProperty(k); }
      for (const k of ["transform", "opacity", "visibility"]) chipEl?.style.removeProperty(k);
      chipVis = true;
      lid?.style.removeProperty("opacity"); lidO = -1;
    },
  };
}

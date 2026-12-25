"use client";
import { useCallback, useRef } from "react";
import KineticName, { type Frame } from "@/components/site/kinetic/KineticName";
import { look, smearStep, trail, type Wet } from "./smear";
import "./fx.css";

const INK = "58, 49, 41"; // wet plaster, the glyph's end of the trail
const MILK = "226, 219, 208"; // the thinned tail, almost the wall's own colour
const VARS = ["--wr-sx", "--wr-sy", "--wr-a", "--wr-m", "--wr-wet"];

/** Puts a letter back to dry plaster: no drag, no trail, no gloss. */
function dry(el: HTMLElement) {
  for (const v of VARS) el.style.removeProperty(v);
  const g = el.firstElementChild as HTMLElement | null;
  if (g) g.style.textShadow = "";
  delete el.dataset.wet;
}

/** Liquid Smear: the name is wet plaster. Wherever the pointer travels through it, the letters' material is carried
 *  along the stroke (smear.ts): the glyph is dragged and stretched, a trail of copies strings back to its place,
 *  thinning to milky plaster, and the wet run is pulled together by a gooey SVG filter with a little gloss on it
 *  (fx.css applies it only to wet letters). Neighbours drag on each other, and the whole name heals over a few
 *  seconds. KineticName keeps the real text, `data-edit`, the touch sweep, the first-view hint and the calm still;
 *  its loop runs only while something is wet or the pointer is near. */
export default function WhiteReliefName({ first, last }: { first: string; last: string }) {
  const st = useRef<{ ws: Wet[]; at: { x: number; y: number } | null; t: number }>({ ws: [], at: null, t: 0 });

  /** One live frame: the pointer's travel smears the letters, then each wet letter is drawn from its smear. */
  const frame = useCallback<Frame>((_root, ls, els, p, now, fs) => {
    const s = st.current;
    if (s.ws.length !== ls.length) s.ws = ls.map((l) => ({ cx: l.cx, cy: l.cy, sx: 0, sy: 0 }));
    ls.forEach((l, i) => { s.ws[i].cx = l.cx; s.ws[i].cy = l.cy; }); // rest centres move on a resize; the smear stays
    const dt = s.t ? (now - s.t) / 1000 : 1 / 60;
    s.t = now;
    const move: [number, number] = p && s.at ? [p.x - s.at.x, p.y - s.at.y] : [0, 0];
    s.at = p ? { x: p.x, y: p.y } : null;
    smearStep(s.ws, p, move, dt, fs);
    for (let i = 0; i < els.length; i++) {
      const w = s.ws[i], el = els[i];
      if (!w || (!w.sx && !w.sy)) { if (el.dataset.wet !== undefined) dry(el); continue; }
      const k = look(w.sx, w.sy, fs), st2 = el.style, g = el.firstElementChild as HTMLElement | null;
      st2.setProperty("--wr-sx", `${k.gx.toFixed(1)}px`);
      st2.setProperty("--wr-sy", `${k.gy.toFixed(1)}px`);
      st2.setProperty("--wr-a", `${k.a.toFixed(1)}deg`);
      st2.setProperty("--wr-m", k.m.toFixed(3));
      st2.setProperty("--wr-wet", k.wet.toFixed(3));
      const sc = 1 + k.m * 0.2; // the glyph is stretched along the smear (fx.css), and its shadows with it
      if (g) g.style.textShadow = trail(k.gx / sc, k.gy / sc, fs, INK, MILK);
      el.dataset.wet = "";
    }
  }, []);

  /** The name fell still (or unmounted): every letter dry, the liquid forgotten. */
  const rest = useCallback((_root: HTMLElement, els: HTMLElement[]) => {
    els.forEach(dry);
    st.current = { ws: [], at: null, t: 0 };
  }, []);

  return (
    <KineticName first={first} last={last} look="whiterelief" frame={frame} rest={rest}
      // the engine's own springs are barely used (the smear moves the glyphs); its energy only keeps the loop alive
      // until the liquid has healed, so it fades slowly
      feel={{ radius: 1.1, push: 0.004, drag: 0, attack: 10, release: 0.5 }}>
      <svg className="wr-defs" width="0" height="0" focusable="false">
        {/* wet plaster: the trail's copies run together into one liquid body, with a gloss where it is thickest */}
        <filter id="wr-smear" x="-140%" y="-90%" width="380%" height="280%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="b" />
          <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 9 -2.4" result="goo" />
          <feSpecularLighting in="b" surfaceScale="2.6" specularConstant=".85" specularExponent="22" lightingColor="#FFFFFF" result="spec">
            <feDistantLight azimuth="-55" elevation="50" />
          </feSpecularLighting>
          <feComposite in="spec" in2="goo" operator="in" result="gloss" />
          <feComposite in="gloss" in2="goo" operator="arithmetic" k1="0" k2=".5" k3="1" k4="0" />
        </filter>
      </svg>
    </KineticName>
  );
}

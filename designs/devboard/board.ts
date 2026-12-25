// The hero's board, drawn as one SVG from a plan (routes.ts): the chip's gold pins around the portrait, the copper
// routes into them with their clearances in the solder mask, and three hidden strokes on every route that together
// make one light pulse (a long faint tail, a body, a white-hot head). Gold and copper are filled with radial gradients
// centred on the lamp, so every pin and trace shares one light and the copper only shows near it. Nothing here runs
// per frame: a pulse is a Web Animation on the strokes' dash offset and ends by itself.
import { NP, pathD, pin, plen, pulseMs, type Board } from "./routes.ts";

const NS = "http://www.w3.org/2000/svg";
const MASK = "#0C0F0E";
// a pulse's three strokes, as shares of the route: [dash length, width factor, opacity]
const COMET: [number, number, number][] = [[0.34, 2.6, 0.22], [0.16, 1.5, 0.7], [0.045, 1.2, 1]];
const COLOURS = { sig: ["#6DFFC0", "#8DFFD0", "#F2FFFA"], pwr: ["#FFB84D", "#FFCF7A", "#FFF6E2"] };

/** What motion.ts keeps of a built board: its lamp-centred gradients, and one launcher per route. */
export type Built = {
  /** Moves every gradient's centre to the lamp (hero px). */
  light: (x: number, y: number) => void;
  /** Sends one pulse down route `i` (toward the chip, or `out` of it); false when it is already carrying one. */
  pulse: (i: number, out?: boolean) => boolean;
  /** Stops every running pulse. */
  stop: () => void;
};

/** An SVG element with attributes, appended to a parent. */
function S<K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, parent: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in at) e.setAttribute(k, String(at[k]));
  parent.appendChild(e);
  return e;
}
/** Rounds to a tenth of a pixel for attribute strings. */
const f = (v: number) => Math.round(v * 10) / 10;

/** Draws the plan into `svg` (emptying it first) for a hero `w` by `h`, with the lamp starting at (`lx`, `ly`).
 *  `uid` keeps the gradient ids apart if two heroes ever share a page. */
export function buildBoard(svg: SVGSVGElement, plan: Board, w: number, h: number, lx: number, ly: number, uid: string): Built {
  svg.replaceChildren();
  svg.setAttribute("viewBox", `0 0 ${f(w)} ${f(h)}`);
  const { chip, u } = plan;
  /** A paint reference to one of this board's gradients. */
  const url = (n: string) => `url(#${uid}${n})`;
  const defs = S("defs", {}, svg);
  /** A radial gradient in hero px, centred on the lamp. */
  const rad = (n: string, r: number, stops: [number, string][]) => {
    const g = S("radialGradient", { id: uid + n, gradientUnits: "userSpaceOnUse", cx: f(lx), cy: f(ly), r: f(r) }, defs);
    for (const [o, c] of stops) S("stop", { offset: o, "stop-color": c }, g);
    return g;
  };
  const span = Math.max(w, 640);
  const lights = [
    rad("gold", span * 0.55, [[0, "#FFF7D6"], [0.12, "#F0CF6E"], [0.45, "#B58A2C"], [1, "#6E5417"]]),
    rad("cu", span * 0.5, [[0, "#5A7168"], [0.35, "#2A3732"], [1, "#161D1A"]]),
  ];

  const gClr = S("g", {}, svg), gCu = S("g", {}, svg), gPart = S("g", {}, svg), gPulse = S("g", {}, svg);
  const tw = Math.max(1.4, 2.1 * u);
  const routes = plan.routes.map((r) => {
    const d = pathD(r.pts), len = plen(r.pts);
    const line = { d, fill: "none", "stroke-linejoin": "round", "stroke-linecap": "round" };
    S("path", { ...line, stroke: MASK, "stroke-width": f(tw * 3.4) }, gClr); // the clearance cut into the pour
    S("path", { ...line, stroke: url("cu"), "stroke-width": f(tw) }, gCu);
    // pathLength 1: dash lengths are shares of the route, whatever its length in px
    const els = COMET.map(([dash, wide, o], k) => S("path", { ...line, pathLength: 1, class: "db-pulse", stroke: COLOURS[r.kind][k], "stroke-width": f(tw * wide), "stroke-opacity": o, "stroke-dasharray": `${dash} 3` }, gPulse));
    return { els, len, live: null as Animation[] | null };
  });

  // the chip's pins: NP gold leads on each side, tucked a little under the lid
  const pw = ((2 * chip.s) / (NP + 1)) * 0.46, lap = 3;
  for (let i = 0; i < NP; i++) {
    const o = pin(chip, i) - pw / 2;
    for (const side of [-1, 1]) {
      const far = side < 0 ? -chip.s - chip.pl : chip.s - lap;
      S("rect", { x: f(chip.cx + o), y: f(chip.cy + far), width: f(pw), height: f(chip.pl + lap), fill: url("gold") }, gPart);
      S("rect", { x: f(chip.cx + far), y: f(chip.cy + o), width: f(chip.pl + lap), height: f(pw), fill: url("gold") }, gPart);
    }
  }
  // silkscreen: the pin 1 mark off the lid's top-left corner
  S("circle", { cx: f(chip.cx - chip.s - chip.pl * 0.3), cy: f(chip.cy - chip.s - chip.pl * 0.3), r: f(Math.max(1.6, chip.pl * 0.24)), fill: "#E7EAE3" }, gPart);

  return {
    light(x, y) { for (const g of lights) { g.setAttribute("cx", String(f(x))); g.setAttribute("cy", String(f(y))); } },
    pulse(i, out = false) {
      const r = routes[i];
      if (!r || r.live || typeof r.els[0].animate !== "function") return false; // one pulse per route at a time
      const long = COMET[0][0], ms = pulseMs(r.len, w);
      r.live = r.els.map((el, k) => {
        const dash = COMET[k][0];
        // toward the chip the head leads at the dash's far end; out of it the path is walked backwards, so the dash's
        // near end leads and all three share it
        const frames = out ? [{ strokeDashoffset: -1, opacity: 1 }, { strokeDashoffset: long, opacity: 1 }] : [{ strokeDashoffset: dash, opacity: 1 }, { strokeDashoffset: dash - 1 - long, opacity: 1 }];
        return el.animate(frames, { duration: ms, easing: "cubic-bezier(.3, 0, .25, 1)" });
      });
      r.live[0].onfinish = r.live[0].oncancel = () => { r.live = null; };
      return true;
    },
    stop() { for (const r of routes) r.live?.forEach((a) => a.cancel()); },
  };
}

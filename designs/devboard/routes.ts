// Dev Board's routing, kept pure so it can be tested. The hero is a circuit board: the portrait is the chip, the
// header's nav links are gold test pads, and copper traces run from the pads and the board's edges into the chip's
// pins. Everything here is geometry in the hero's own CSS pixels (origin at its top-left corner); board.ts turns a
// plan into SVG, motion.ts sends light pulses down the routes. Routes only ever run straight or at 45 degrees, the
// way a board is routed.

/** A polyline as a flat x, y list. */
export type Pts = number[];

/** The chip in the hero: the lid's centre and half side, its pin length, and how many pins each side carries. */
export type Chip = { cx: number; cy: number; s: number; pl: number; np: number };

/** One copper route, always listed from its far end to the chip's pin. `sig` routes pulse mint, `pwr` routes amber. */
export type Route = { pts: Pts; kind: "sig" | "pwr" };

/** Where the three small parts in the hero's bottom-left corner sit (their centres); null when the hero is narrow. */
export type Parts = { tp: [number, number]; led: [number, number]; rst: [number, number] };

export type Board = { chip: Chip; u: number; routes: Route[]; nav: number; parts: Parts | null };

export type BoardInput = {
  /** The hero's size. */
  w: number; h: number;
  /** The header's height (the nav pads sit on its centre line) and the page gutter. */
  head: number; gutter: number;
  /** The portrait figure's square box. */
  fig: { x: number; y: number; w: number };
  /** The nav pads' centre x, left to right. */
  nav: number[];
  /** A two-column hero: the nav and corner routes are drawn. A stacked (phone) hero keeps only the edge routes. */
  wide: boolean;
};

export const NP = 7; // pins on each side of the chip
export const LID = 92 / 400; // the lid's half side as a share of the figure (see devboard.css --db-lid)
export const PIN = 14 / 400; // a pin's length as a share of the figure
/** Where the corner parts sit, measured from the hero's left gutter and its bottom edge (devboard.css places the
 *  real button and LED from the same numbers). */
export const PART_Y = 40, PART_X = { tp: 200, led: 120, rst: 36 };

/** The length of a polyline. */
export function plen(p: Pts): number {
  let l = 0;
  for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return l;
}

/** SVG path data for a polyline, rounded to a tenth of a pixel. */
export function pathD(p: Pts): string {
  let d = "";
  for (let i = 0; i < p.length; i += 2) d += `${i ? "L" : "M"}${Math.round(p[i] * 10) / 10} ${Math.round(p[i + 1] * 10) / 10}`;
  return d;
}

/** The same polyline walked from its other end. */
export function reversed(p: Pts): Pts {
  const out: Pts = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]);
  return out;
}

/** A route that drops, jogs sideways on a 45 degree diagonal and drops again. With no room for the diagonal it is
 *  one straight segment. */
export function dogV(x0: number, y0: number, x1: number, y1: number): Pts {
  const adx = Math.abs(x1 - x0), v = y1 - y0 - adx;
  if (adx < 0.5 || v < 0) return [x0, y0, x1, y1];
  return [x0, y0, x0, y0 + v * 0.5, x1, y0 + v * 0.5 + adx, x1, y1];
}

/** Down from a pad to a lane, along the lane, then down into a pin, each corner chamfered at 45 degrees by `c`.
 *  When the pin is nearly under the pad, or the lane does not fit between them, it is a single dog-leg instead. */
export function busDown(x0: number, y0: number, x1: number, y1: number, lane: number, c: number): Pts {
  const dir = x1 < x0 ? -1 : 1;
  if (Math.abs(x1 - x0) < c * 2 + 1 || lane - c <= y0 || lane + c >= y1) return dogV(x0, y0, x1, y1);
  return [x0, y0, x0, lane - c, x0 + dir * c, lane, x1 - dir * c, lane, x1, lane + c, x1, y1];
}

/** From a part's foot down to a lane, along it to the right, up a riser and into one of the chip's left pins
 *  (chamfer `c`). null when the pieces do not fit in that order. */
export function busLeft(x0: number, y0: number, lane: number, riser: number, x1: number, y1: number, c: number): Pts | null {
  if (x0 + c >= riser - c || riser + c >= x1 || y0 >= lane - c || y1 + c >= lane - c) return null;
  return [x0, y0, x0, lane - c, x0 + c, lane, riser - c, lane, riser, lane - c, riser, y1 + c, riser + c, y1, x1, y1];
}

/** A pin's offset from the chip's centre along its side (pin 0 first). */
export const pin = (c: Chip, i: number) => -c.s + ((2 * c.s) / (c.np + 1)) * (i + 1);

/** Lays the hero's board out for its measured size: the chip on the portrait, a route from every nav pad into a
 *  top pin, three power routes from the corner parts into the left pins, a pair to the right edge and three routes
 *  off the bottom edge. A narrow hero keeps only the pairs to either edge and the routes off the bottom. */
export function planBoard(inp: BoardInput): Board {
  const { w, h, head, gutter, fig } = inp;
  const u = Math.max(0.7, Math.min(1.5, w / 1200)); // the board's scale: trace widths and clearances follow it
  const chip: Chip = { cx: fig.x + fig.w / 2, cy: fig.y + fig.w / 2, s: fig.w * LID, pl: fig.w * PIN, np: NP };
  const reach = chip.s + chip.pl, c = 7 * u, routes: Route[] = [];
  let parts: Parts | null = null, nav = 0;

  if (inp.wide) {
    // nav pads into the middle top pins. Lanes are stacked so no route crosses another: a pad nearer the chip
    // takes a higher lane, so its drop never meets a lane that is still running under it.
    nav = Math.min(inp.nav.length, NP - 2);
    const first = Math.round((NP - nav) / 2);
    const right = nav > 0 && chip.cx >= inp.nav.slice(0, nav).reduce((a, b) => a + b, 0) / nav;
    for (let j = 0; j < nav; j++) {
      const lane = head + 22 * u + (right ? nav - 1 - j : j) * 10 * u;
      routes.push({ kind: "sig", pts: busDown(inp.nav[j], head / 2, chip.cx + pin(chip, first + j), chip.cy - reach, lane, c) });
    }
    // the corner parts into three left pins. The top pin takes the leftmost riser, the highest lane and the nearest
    // part, so the three run nested without crossing.
    const py = h - PART_Y, foot = py + 9, left = chip.cx - reach;
    const dest = [gutter + PART_X.tp, gutter + PART_X.led, gutter + PART_X.rst];
    const power = [1, 3, 5].map((p, i) => busLeft(dest[i], foot, h - 16 + i * 5, left - 12 * u - (2 - i) * 9 * u, left, chip.cy + pin(chip, p), c));
    if (power.every((p) => p)) {
      power.forEach((p) => routes.push({ kind: "pwr", pts: p! }));
      parts = { tp: [dest[0], py], led: [dest[1], py], rst: [dest[2], py] };
    }
  } else {
    for (const i of [2, 4]) routes.push({ kind: "sig", pts: [-4, chip.cy + pin(chip, i), chip.cx - reach, chip.cy + pin(chip, i)] });
  }
  // a pair to the right edge, and three routes off the hero's foot (they lead on down the page)
  for (const i of [2, 4]) routes.push({ kind: "sig", pts: [w + 4, chip.cy + pin(chip, i), chip.cx + reach, chip.cy + pin(chip, i)] });
  for (const i of [1, 3, 5]) routes.push({ kind: "sig", pts: [chip.cx + pin(chip, i), h + 4, chip.cx + pin(chip, i), chip.cy + reach] });
  return { chip, u, routes, nav, parts };
}

/** Distance from a point to a segment. */
function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/** The route passing closest to a point (the one a click launches a pulse on), or -1 with no routes. */
export function nearestRoute(routes: Route[], x: number, y: number): number {
  let best = -1, bd = Infinity;
  routes.forEach((r, i) => {
    for (let k = 2; k < r.pts.length; k += 2) {
      const d = segDist(x, y, r.pts[k - 2], r.pts[k - 1], r.pts[k], r.pts[k + 1]);
      if (d < bd) { bd = d; best = i; }
    }
  });
  return best;
}

/** How brightly the lamp lights a gold pad `d` px away (1 under it, 0 beyond `reach`); `floor` is the room's light. */
export function padLit(d: number, reach: number, floor = 0.18): number {
  const n = Math.max(0, 1 - d / Math.max(1, reach));
  return floor + (1 - floor) * n * n;
}

/** How long a pulse takes to run a route of length `len` on a hero `w` wide, in ms: fast, and never a blink. */
export const pulseMs = (len: number, w: number) => Math.round(Math.max(260, Math.min(820, (len / Math.max(320, w * 0.9)) * 1000)));

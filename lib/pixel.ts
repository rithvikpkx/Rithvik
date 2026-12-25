/** The pixel dashboards' drawing data: every figure is a grid of squares written as a string, one character per
 *  square, left to right then top to bottom ("." = no square, a digit = a tone below). Pure and serializable, so
 *  server components build figures and components/admin/Px.tsx only paints them. */
import { LAND, MARK } from "./pixel-art.ts";

/** Tones: greys by weight, then the only three colours. Lime = live or good, orange = needs attention, teal = map only. */
export const TONE = { empty: "0", faint: "1", low: "2", mid: "3", high: "4", white: "5", lime: "6", orange: "7", teal: "8", land: "9" } as const;
/** The colours behind the tone digits, in order. */
export const COLORS = ["#151518", "#2a2a30", "#45454d", "#6b6b75", "#a1a1ab", "#ebebef", "#86ff45", "#f26b2b", "#4fd8b4", "#33333b"];

/** A tooltip: the value, then a quieter note. */
export type Tip = [string, string];
/** One figure. `tips` are keyed by square index, or by column when `col` is set. */
export type Pixels = { cols: number; rows: number; cells: string; tips?: Record<number, Tip>; col?: boolean };

/** Builds a figure's cells from a function of column and row. */
export function grid(cols: number, rows: number, at: (c: number, r: number) => string): string {
  let s = "";
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s += at(c, r);
  return s;
}

/** Column and row edges (device pixels) and the gap for a figure `w` device pixels wide. Squares differ by at most one
 *  device pixel, so the figure always fills its width exactly. */
export function edges(cols: number, rows: number, w: number, dpr: number): { x: number[]; y: number[]; gap: number } {
  const css = w / dpr / cols;
  const gap = Math.max(1, Math.round((css > 13 ? 3 : css > 6.5 ? 2 : 1) * dpr));
  const pitch = (w + gap) / cols;
  const run = (n: number) => Array.from({ length: n + 1 }, (_, i) => Math.round(i * pitch));
  return { x: run(cols), y: run(rows), gap };
}

/** Adds up every `k` neighbours. */
export function merge(v: number[], k: number): number[] {
  if (k <= 1) return v;
  return Array.from({ length: Math.ceil(v.length / k) }, (_, i) => v.slice(i * k, i * k + k).reduce((a, b) => a + b, 0));
}

/** What one row is worth so `max` fits: small whole counts get whole blocks (one person = a fixed number of rows). */
export function rowUnit(max: number, rows: number, whole: boolean): number {
  if (max <= 0) return 1;
  return whole && max <= rows ? 1 / Math.floor(rows / max) : max / rows;
}

/** A column chart: the newest bucket is lime, the part above the previous period is brighter, and where the previous
 *  period was higher its ghost shows. Also returns the value at the top edge, for the axis. */
export function columns({ now, prev, rows, width, tips }: { now: number[]; prev?: number[] | null; rows: number; width: number; tips?: Tip[] }): Pixels & { top: number } {
  if (!now.length) return { cols: width, rows, cells: TONE.empty.repeat(width * rows), top: 0 };
  const per = Math.max(1, Math.floor(width / now.length)), cols = now.length * per;
  const unit = rowUnit(Math.max(0, ...now, ...(prev ?? [])), rows, [...now, ...(prev ?? [])].every(Number.isInteger));
  const height = (v: number) => (v > 0 ? Math.max(1, Math.min(rows, Math.round(v / unit))) : 0);
  const n = now.map(height), p = prev ? now.map((_, i) => height(prev[i] ?? 0)) : null;
  const cells = grid(cols, rows, (c, r) => {
    const b = Math.floor(c / per), h = rows - r;
    if (h <= n[b]) return b === now.length - 1 ? TONE.lime : p && h > p[b] ? TONE.high : TONE.mid;
    return p && h <= p[b] ? TONE.faint : TONE.empty;
  });
  return { cols, rows, cells, top: unit * rows, col: true, tips: tips && Object.fromEntries(Array.from({ length: cols }, (_, c) => [c, tips[Math.floor(c / per)]])) };
}

/** Health checks from the 24 hours before `end`, one square per five minutes, read down each column then across. Faster
 *  checks are darker, failures orange, the newest good one lime; a slot with no check stays empty. */
export function checkGrid(checks: { t: number | string; ok: boolean; ms: number | null }[], end: number, cols: number, label: (t: number) => string): Pixels {
  const N = 288, STEP = 300_000, rows = N / cols;
  const slot = Array<string>(N).fill(TONE.empty), tips: Record<number, Tip> = {};
  const times = checks.map((c) => (typeof c.t === "number" ? c.t : Date.parse(c.t)));
  const good = checks.filter((c) => c.ok && c.ms !== null).map((c) => c.ms!).sort((a, b) => a - b);
  const at = (q: number) => good[Math.min(good.length - 1, Math.floor(q * good.length))] ?? 0;
  const [q1, q2, q3] = [at(0.4), at(0.75), at(0.92)];
  let newest = -1;
  checks.forEach((c, i) => {
    const k = N - 1 - Math.floor((end - times[i]) / STEP);
    if (!(k >= 0 && k < N)) return;
    const cell = (k % rows) * cols + Math.floor(k / rows);
    // two checks in one slot: a failure is never hidden by a success
    if (slot[k] !== TONE.orange) {
      slot[k] = !c.ok ? TONE.orange : c.ms === null || c.ms <= q1 ? TONE.faint : c.ms <= q2 ? TONE.low : c.ms <= q3 ? TONE.mid : TONE.high;
      tips[cell] = [label(times[i]), c.ok ? (c.ms === null ? "ok" : `${Math.round(c.ms)} ms`) : "failed"];
    }
    newest = Math.max(newest, k);
  });
  if (newest >= 0 && slot[newest] !== TONE.orange) slot[newest] = TONE.lime;
  return { cols, rows, cells: grid(cols, rows, (c, r) => slot[c * rows + r]), tips };
}

/** One square per percent, 20 x 5, filled column by column in the order given; tones follow the order. */
export function waffle(parts: { label: string; pct: number }[]): Pixels {
  const cum: number[] = [];
  let acc = 0;
  parts.forEach((p, i) => { acc += p.pct * 100; while (cum.length < Math.min(100, Math.round(acc))) cum.push(i); });
  const tips: Record<number, Tip> = {};
  const cells = grid(20, 5, (c, r) => {
    const i = cum[c * 5 + r];
    if (i === undefined) return TONE.empty;
    tips[r * 20 + c] = [parts[i].label, `${Math.round(parts[i].pct * 100)}%`];
    return PART_TONES[Math.min(i, PART_TONES.length - 1)];
  });
  return { cols: 20, rows: 5, cells, tips };
}
export const PART_TONES = [TONE.white, TONE.high, TONE.mid, TONE.low, TONE.faint];

/** One square per answer, newest first: cached dark, then brighter the longer it took, failures orange. */
export function answerGrid(samples: { total: number | null; cached: boolean; err: boolean }[], cols = 20, max = 180): Pixels {
  const s = samples.slice(0, max), rows = Math.max(1, Math.ceil(s.length / cols)), tips: Record<number, Tip> = {};
  const cells = grid(cols, rows, (c, r) => {
    const i = r * cols + c, x = s[i];
    if (!x) return s.length ? "." : TONE.empty;
    tips[i] = [x.err ? "Failed" : x.total === null ? "Answered" : `${(x.total / 1000).toFixed(1)} s`, x.cached ? "from cache" : "answer"];
    if (x.err) return TONE.orange;
    if (x.cached) return TONE.faint;
    const ms = x.total ?? 0;
    return ms < 1700 ? TONE.low : ms < 2600 ? TONE.mid : ms < 4000 ? TONE.high : TONE.white;
  });
  return { cols, rows, cells, tips };
}

/* ── map ─────────────────────────────────────────────────────────────────────────────────────────────── */
export const MAP_COLS = LAND[0].length, MAP_ROWS = LAND.length;
const DEG = 360 / MAP_COLS, NORTH = 78, WEST = -170;
/** Where the trails end: West Lafayette. */
export const HOME: [number, number] = [40.43, -86.91];
export type Place = { lat: number; lng: number; value: number; label: string; today?: boolean };

/** The map square a coordinate falls in, clamped to the map (which starts at 170W, so the far Pacific wraps). */
export function mapCell(lat: number, lng: number): [number, number] {
  const x = Math.floor((((lng - WEST) % 360) + 360) % 360 / DEG);
  return [Math.min(MAP_COLS - 1, x), Math.min(MAP_ROWS - 1, Math.max(0, Math.floor((NORTH - lat) / DEG)))];
}

/** Grey land with one solid square per place: lime when someone was there in the last day, else teal; white for home.
 *  `bold` draws each place two by two, for phones where a single square is under 3 px. */
export function mapGrid(places: Place[], home = true, bold = false): Pixels {
  const at = new Map<number, Place[]>();
  for (const p of places) { const [c, r] = mapCell(p.lat, p.lng), k = r * MAP_COLS + c; at.set(k, [...(at.get(k) ?? []), p]); }
  const [hc, hr] = mapCell(...HOME), hk = hr * MAP_COLS + hc, tips: Record<number, Tip> = {};
  const cells = grid(MAP_COLS, MAP_ROWS, (c, r) => {
    const k = r * MAP_COLS + c, here = at.get(k);
    if (!here && bold) {
      const near = [c && at.get(k - 1), r && at.get(k - MAP_COLS), c && r && at.get(k - MAP_COLS - 1)].find(Boolean) as Place[] | undefined;
      if (near) return near.some((p) => p.today) ? TONE.lime : TONE.teal;
    }
    if (here) {
      const n = here.reduce((s, p) => s + p.value, 0);
      tips[k] = [here.length > 2 ? `${here[0].label} and ${here.length - 1} nearby` : here.map((p) => p.label).join(" + "), `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`];
      return here.some((p) => p.today) ? TONE.lime : TONE.teal;
    }
    if (home && k === hk) return TONE.white;
    return LAND[r][c] === "#" ? TONE.land : ".";
  });
  return { cols: MAP_COLS, rows: MAP_ROWS, cells, tips };
}

/** The squares a trail steps through from `a` to `b`: one square at a time, never diagonal, in long flat runs. */
export function trail(a: [number, number], b: [number, number]): [number, number][] {
  let [x, y] = a;
  const out: [number, number][] = [[x, y]], flat = Math.max(1, Math.round((Math.abs(b[0] - x) / Math.max(1, Math.abs(b[1] - y))) * 4));
  while (x !== b[0] || y !== b[1]) {
    for (let i = 0; x !== b[0] && (i < flat || y === b[1]); i++) out.push([(x += Math.sign(b[0] - x)), y]);
    for (let i = 0; y !== b[1] && (i < 4 || x === b[0]); i++) out.push([x, (y += Math.sign(b[1] - y))]);
  }
  return out;
}

/* ── small marks ─────────────────────────────────────────────────────────────────────────────────────── */
/** A mirrored 5 x 5 face for an id hash: the same visitor always gets the same one; `known` people are brighter. */
export function sigilCells(hash: number, known: boolean): string {
  return grid(5, 5, (c, r) => {
    const v = (hash >>> (r * 3 + (c > 2 ? 4 - c : c))) & 3;
    return v === 3 ? (known ? TONE.white : TONE.high) : v === 2 ? TONE.mid : v === 1 ? TONE.faint : TONE.empty;
  });
}

/** The ouroboros as squares, with a lit head at `turn` (0-1 around the ring) and a fading tail; no `turn` = at rest. */
export function markCells(turn: number | null, head: string = TONE.lime): string {
  const n = MARK.length, mid = (n - 1) / 2;
  return grid(n, n, (x, y) => {
    if (MARK[y][x] !== "#") return ".";
    if (turn === null) return TONE.low;
    const q = (((turn - Math.atan2(y - mid, x - mid) / (Math.PI * 2)) % 1) + 1) % 1;
    return q < 0.07 ? head : q < 0.16 ? TONE.high : q < 0.3 ? TONE.mid : TONE.low;
  });
}
export const MARK_SIZE = MARK.length;

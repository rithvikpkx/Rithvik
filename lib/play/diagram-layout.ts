/** Lays out a whiteboard diagram (lib/agent/diagram) left to right: back edges found by a depth-first walk are set aside
 *  so cycles can't loop, each box goes in the layer of its longest path from a source, one barycentre pass orders each
 *  layer by where its parents sit, and every box is BOX_W x BOX_H on a grid, so none can overlap. Arrows (back edges
 *  too) run between box borders along the line joining their centres. Not kgLayout: that is radial and typed to the
 *  knowledge graph's own node kinds. Pure (no "@/" imports) so node:test can load it. */

export const BOX_W = 180;
export const BOX_H = 64;
export const GAP_X = 110;
export const GAP_Y = 48;

export type LayoutBox = { id: string; x: number; y: number; w: number; h: number; layer: number };
export type LayoutArrow = { from: string; to: string; x1: number; y1: number; x2: number; y2: number; back: boolean };
export type Layout = { boxes: LayoutBox[]; arrows: LayoutArrow[]; width: number; height: number };

/** Edge keys a depth-first walk (in node order) closes a cycle with: drawn, but ignored for layering. */
function backEdges(ids: readonly string[], out: ReadonlyMap<string, string[]>): Set<string> {
  const back = new Set<string>(), state = new Map<string, 1 | 2>(); // 1 = on the walk's path, 2 = finished
  for (const root of ids) {
    if (state.has(root)) continue;
    // an explicit stack (node, next child index), so a long chain can't overflow the call stack
    const stack: [string, number][] = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1], kids = out.get(top[0]) ?? [];
      if (top[1] >= kids.length) { state.set(top[0], 2); stack.pop(); continue; }
      const k = kids[top[1]++];
      if (state.get(k) === 1) back.add(`${top[0]}>${k}`);
      else if (!state.has(k)) { state.set(k, 1); stack.push([k, 0]); }
    }
  }
  return back;
}

/** The point where the segment from a box's centre towards (tx, ty) leaves the box, `pad` px further out. */
function border(b: LayoutBox, tx: number, ty: number, pad = 6): [number, number] {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const t = Math.min(dx ? (b.w / 2) / Math.abs(dx) : Infinity, dy ? (b.h / 2) / Math.abs(dy) : Infinity);
  const len = Math.hypot(dx, dy);
  return [cx + dx * t + (dx / len) * pad, cy + dy * t + (dy / len) * pad];
}

/** Lays out `nodes` (in their given order) and `edges`; edges naming an unknown node are skipped. */
export function layoutDiagram(nodes: readonly { id: string }[], edges: readonly { from: string; to: string }[]): Layout {
  const ids = nodes.map((n) => n.id), known = new Set(ids);
  const valid = edges.filter((e) => known.has(e.from) && known.has(e.to) && e.from !== e.to);
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of valid) out.get(e.from)!.push(e.to);
  const back = backEdges(ids, out);
  const dag = valid.filter((e) => !back.has(`${e.from}>${e.to}`));

  // longest path from a source, in topological order (Kahn); the DAG has no cycles, so every node is reached
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const e of dag) indeg.set(e.to, indeg.get(e.to)! + 1);
  const layer = new Map(ids.map((id) => [id, 0]));
  const queue = ids.filter((id) => indeg.get(id) === 0);
  while (queue.length) {
    const u = queue.shift()!;
    for (const e of dag) {
      if (e.from !== u) continue;
      layer.set(e.to, Math.max(layer.get(e.to)!, layer.get(u)! + 1));
      indeg.set(e.to, indeg.get(e.to)! - 1);
      if (indeg.get(e.to) === 0) queue.push(e.to);
    }
  }

  const depth = Math.max(0, ...layer.values()) + 1;
  const cols: string[][] = Array.from({ length: depth }, () => []);
  for (const id of ids) cols[layer.get(id)!].push(id);
  // one barycentre pass: each layer sorted by the mean row of its parents in the layer before (no parents: keeps its row)
  for (let l = 1; l < depth; l++) {
    const prev = cols[l - 1];
    const bary = (id: string, i: number) => {
      const rows = dag.filter((e) => e.to === id && prev.includes(e.from)).map((e) => prev.indexOf(e.from));
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : i;
    };
    cols[l] = cols[l].map((id, i) => ({ id, b: bary(id, i), i })).sort((a, b) => a.b - b.b || a.i - b.i).map((x) => x.id);
  }

  const tallest = Math.max(...cols.map((c) => c.length));
  const height = tallest * BOX_H + (tallest - 1) * GAP_Y;
  const boxes: LayoutBox[] = [];
  cols.forEach((col, l) => {
    const top = (height - (col.length * BOX_H + (col.length - 1) * GAP_Y)) / 2; // each column centred on the tallest
    col.forEach((id, row) => boxes.push({ id, x: l * (BOX_W + GAP_X), y: top + row * (BOX_H + GAP_Y), w: BOX_W, h: BOX_H, layer: l }));
  });
  boxes.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); // back in the caller's (spoken) order
  const at = new Map(boxes.map((b) => [b.id, b]));
  const arrows = valid.map((e): LayoutArrow => {
    const a = at.get(e.from)!, b = at.get(e.to)!;
    const [x1, y1] = border(a, b.x + b.w / 2, b.y + b.h / 2), [x2, y2] = border(b, a.x + a.w / 2, a.y + a.h / 2);
    const isBack = back.has(`${e.from}>${e.to}`);
    // a back edge shifts sideways, so a two-way pair (a -> b, b -> a) shows as two arrows, not one
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, s = isBack ? 12 : 0, ox = (-(y2 - y1) / len) * s, oy = ((x2 - x1) / len) * s;
    return { from: e.from, to: e.to, x1: x1 + ox, y1: y1 + oy, x2: x2 + ox, y2: y2 + oy, back: isBack };
  });
  return { boxes, arrows, width: depth * BOX_W + (depth - 1) * GAP_X, height };
}

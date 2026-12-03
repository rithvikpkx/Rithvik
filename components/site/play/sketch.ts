import { convertToExcalidrawElements, getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Diagram, NodeKind } from "@/lib/agent/diagram";
import { layoutDiagram } from "@/lib/play/diagram-layout";

/** Turns a whiteboard diagram into Excalidraw elements for the Artboard: our layout (lib/play/diagram-layout), our shapes
 *  and colours, nothing from the model but labels. The whole diagram is converted once, with our own ids, so the arrows'
 *  bindings resolve; the board then reveals it step by step. Every element carries customData.rag (the sketch's id), the
 *  one thing replacing or removing a sketch goes by, so the visitor's own drawing is never touched. Imported only by
 *  the Artboard, inside its lazy chunk. */

/** Box fills per kind, from Excalidraw's own palette (its dark theme inverts them on screen). */
const FILL: Record<NodeKind, string> = { client: "#a5d8ff", service: "#b2f2bb", model: "#d0bfff", data: "#ffec99", external: "#e9ecef" };
/** Space between the visitor's drawing and the sketch, and above the sketch for its title. */
const BESIDE = 160;
const TITLE_GAP = 64;

/** A converted sketch: its id, its elements, and the step (0-based box index) at which each element appears. */
export type BuiltSketch = { id: string; elements: ExcalidrawElement[]; stepOf: (e: ExcalidrawElement) => number; steps: number };

/** Whether `e` belongs to one of RAG's sketches. */
export const isRag = (e: ExcalidrawElement): boolean => typeof e.customData?.rag === "string";

/** Builds `d` beside `scene`'s own (non-RAG, live) elements: to their right and top-aligned, or at the origin. */
export function buildSketch(d: Diagram, scene: readonly ExcalidrawElement[]): BuiltSketch {
  const id = `rag-${Date.now().toString(36)}`;
  const own = scene.filter((e) => !e.isDeleted && !isRag(e));
  const [, minY, maxX] = own.length ? getCommonBounds(own) : [0, 0, -BESIDE, 0];
  const ox = maxX + BESIDE, oy = minY + TITLE_GAP;
  const l = layoutDiagram(d.nodes, d.edges);
  const key = (part: string) => `${id}-${part}`;
  const customData = { rag: id };
  const boxStep = new Map(d.nodes.map((n, i) => [key(`n-${n.id}`), i]));

  const skeleton = [
    { type: "text", id: key("title"), x: ox, y: oy - TITLE_GAP, text: d.title, fontSize: 28, customData },
    ...l.boxes.map((b) => {
      const n = d.nodes.find((x) => x.id === b.id)!;
      return {
        type: "rectangle", id: key(`n-${b.id}`), x: ox + b.x, y: oy + b.y, width: b.w, height: b.h,
        backgroundColor: n.kind ? FILL[n.kind] : "transparent", fillStyle: "solid", roundness: { type: 3 }, customData,
        label: { text: n.sub ? `${n.label}\n${n.sub}` : n.label, fontSize: n.sub ? 16 : 20 },
      };
    }),
    ...l.arrows.map((a, i) => {
      const label = d.edges.find((e) => e.from === a.from && e.to === a.to)?.label;
      return {
        type: "arrow", id: key(`e-${i}`), x: ox + a.x1, y: oy + a.y1, points: [[0, 0], [a.x2 - a.x1, a.y2 - a.y1]],
        start: { id: key(`n-${a.from}`) }, end: { id: key(`n-${a.to}`) }, customData, ...(label ? { label: { text: label, fontSize: 14 } } : {}),
      };
    }),
  ] as unknown as ExcalidrawElementSkeleton[]; // plain points stand in for Excalidraw's branded point tuples

  // the bound texts it generates don't inherit customData, so every element is tagged here
  const elements = convertToExcalidrawElements(skeleton, { regenerateIds: false }).map((e) => ({ ...e, customData }) as ExcalidrawElement);
  const byId = new Map(elements.map((e) => [e.id, e]));
  /** A box appears at its own step, an arrow once both its ends show, a label with what it labels, the title first. */
  const stepOf = (e: ExcalidrawElement): number => {
    if (e.type === "text" && e.containerId) { const c = byId.get(e.containerId); return c ? stepOf(c) : 0; }
    if (e.type === "arrow") return Math.max(boxStep.get(e.startBinding?.elementId ?? "") ?? 0, boxStep.get(e.endBinding?.elementId ?? "") ?? 0);
    return boxStep.get(e.id) ?? 0;
  };
  return { id, elements, stepOf, steps: d.nodes.length };
}

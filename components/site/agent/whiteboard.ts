import type { Diagram } from "@/lib/agent/diagram";
import { openSketcher, type BusHost, type Sketch } from "../play/bus";
import { calm } from "./cursor";
import { dropWalk, startWalk } from "./walk";

/** How long the Artboard (a lazy Excalidraw chunk) gets to open and register before the sketch is given up. */
const OPEN_WAIT_MS = 8000;

/** Opens the Artboard in the Play window, draws a diagram the server already checked, and walks through it box by box,
 *  so each box appears as its line is spoken (all at once when calm). Resolves to false when the board didn't load (the
 *  caller explains in words or shows a card instead). */
export async function sketchOnBoard(d: Diagram, host: BusHost): Promise<boolean> {
  dropWalk("board");
  const board = await openSketcher(host, OPEN_WAIT_MS);
  if (!board) return false;
  let sketch: Sketch;
  try {
    sketch = board.draw(d, { onGone: () => dropWalk("board") });
  } catch (err) { // Excalidraw refused the elements: as for a board that never loaded
    console.warn("[whiteboard] draw failed", err);
    return false;
  }
  const all = () => sketch.reveal(d.nodes.length); // a removed sketch ignores this
  if (calm()) all();
  void startWalk({
    kind: "board", title: "Sketch", steps: d.nodes.map((n) => ({ line: n.say ?? "", label: n.label })),
    act: (_s, i) => { if (!calm()) sketch.reveal(i + 1); },
    paused: all, ended: all, // the visitor has the floor: never leave it half drawn
  });
  return true;
}

import type { Diagram } from "@/lib/agent/diagram";
import { openSketcher, type BusHost } from "../play/bus";
import { narrate, type Narration } from "./narrate";

/** The whiteboard driver (Whiteboard architect, X-ray): opens the Artboard in the Play window, draws a diagram the
 *  server already checked, and narrates it box by box through the narration sequencer, so each box appears as its line
 *  is spoken. In performance mode (or with reduced motion) every box shows at once and the lines are still spoken. */

/** How long the Artboard (a lazy Excalidraw chunk) gets to open and register before the sketch is given up. */
const OPEN_WAIT_MS = 8000;
let current: Narration | null = null;

/** Draws `d` on the whiteboard and starts narrating it; a newer sketch stops this one's narration. Resolves to false
 *  when the board didn't load (the caller explains in words or shows a card instead). */
export async function sketchOnBoard(d: Diagram, host: BusHost): Promise<boolean> {
  current?.send("stop");
  const board = await openSketcher(host, OPEN_WAIT_MS);
  if (!board) return false;
  let narration: Narration | null = null;
  const sketch = board.draw(d, { onGone: () => narration?.send("stop") });
  const calm = document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calm) sketch.reveal(d.nodes.length);
  narration = current = narrate({ steps: d.nodes.map((n) => ({ line: n.say ?? "" })), act: (_, i) => { if (!calm) sketch.reveal(i + 1); } });
  // however it ends (spoken through, stopped, voice mode over), the whole sketch stays; a removed one ignores this
  void narration.done.then(() => { sketch.reveal(d.nodes.length); if (current === narration) current = null; });
  return true;
}

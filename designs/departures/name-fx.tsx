"use client";
import { useContext, useLayoutEffect, useRef } from "react";
import KineticName from "@/components/site/kinetic/KineticName";
import { EditModeContext } from "@/components/EditModeProvider";
import { calm, flapBoard } from "./board";
import "./fx.css";

/** Departures: the name is the big module of a station's split-flap board, one real flap cell per letter (fx.css).
 *  On arrival the board deals itself in from blank, left to right, every cell falling through the drum to its
 *  letter; running the mouse across it flutters the flaps it brushes; pressing it deals it again. The letters stay
 *  the kinetic name's own cells (so editing, the accessible name and the touch sweep keep working); they barely
 *  move, since flaps sit on a fixed hinge. Calm: the finished board, no motion. */
export default function DeparturesName({ first, last }: { first: string; last: string }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const ed = useContext(EditModeContext);
  const plain = !!(ed?.isEditing && ed.inlineOn); // the inline editor gets plain text, so there are no cells to drive

  // a layout effect, so the board is blank before the first paint instead of flashing the name and then blanking it
  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root || plain) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>(".kn-l"));
    if (!els.length) return;
    const board = flapBoard(els, root);
    const still = calm();
    board.reset(!still);
    const timer = still ? 0 : window.setTimeout(() => board.deal(0), 380); // after the hero's rise has begun
    /** A click or tap on the name deals it again from blank (a click, so a scroll that starts on it never does). */
    const press = (e: MouseEvent) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey) board.deal(0, true); };
    /** Performance mode or reduced motion switched on mid-deal: show the finished board at once. */
    const mode = () => { if (calm()) board.settle(); };
    const mo = new MutationObserver(mode);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    root.addEventListener("click", press);
    return () => { clearTimeout(timer); mo.disconnect(); root.removeEventListener("click", press); board.destroy(); };
  }, [plain, first, last]);

  return (
    <span ref={wrap} className="dp-name">
      <KineticName first={first} last={last} look="departures" className="dp-flap" feel={{ radius: 1, push: 0.004, drag: 0.004, attack: 8, release: 3 }} />
    </span>
  );
}

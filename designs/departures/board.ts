// Departures: drives a row of split-flap cells in the DOM (the hero name, each section title). The cells are the
// kinetic letter cells (`.kn-l` > `.kn-g`, from components/site/kinetic); this writes only data attributes and two
// custom properties on them, and fx.css draws the card halves and the falling flap from those. One rAF per board,
// alive only while a flap is falling; nothing runs at rest, in a hidden tab or when calm.
import { advance, cell, flutter, pose, send, type Cell } from "./flaps";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

type Item = { el: HTMLElement; g: HTMLElement; real: string; c: Cell; hot: number };

/** A live board: deal it in (from blank or from its own text), flutter a cell or all of them, or settle at once. */
export type Board = {
  /** Shows every cell blank (`blank`) or on its own character, with no motion. */
  reset(blank: boolean): void;
  /** Flips every cell to its own character in a left-to-right cascade; `fromBlank` first blanks the board. */
  deal(delay?: number, fromBlank?: boolean): void;
  /** A brushed cell falls two characters on and back (throttled per cell). */
  flutter(i: number, delay?: number): void;
  /** A ripple of flutters along the whole board. */
  ripple(delay?: number): void;
  /** Stops all motion and shows the real characters. */
  settle(): void;
  /** Undoes everything this board wrote. */
  destroy(): void;
};

/** Builds a board over `els` (each a `.kn-l` holding a `.kn-g`). `hover`, when given, flutters the cell under a
 *  moving mouse pointer, as running a hand across a real board does. */
export function flapBoard(els: HTMLElement[], hover?: HTMLElement): Board {
  const items: Item[] = [];
  els.forEach((el, i) => {
    const g = el.querySelector<HTMLElement>(".kn-g");
    if (!g) return;
    const real = (el.dataset.c ?? g.textContent ?? " ").toUpperCase();
    items.push({ el, g, real, c: cell(real, i * 7 + 3), hot: 0 });
  });
  const active = new Set<Item>();
  let raf = 0, last = 0, alive = true;

  /** Mirrors one cell's pose into its attributes (fx.css reads data-a/-b on the glyph, data-h/-f and --fa/--fl on the cell). */
  const write = (it: Item) => {
    const p = pose(it.c), { el, g } = it;
    if (g.dataset.a !== p.a) g.dataset.a = p.a;
    if (g.dataset.b !== p.b) g.dataset.b = p.b;
    if (p.half) {
      el.dataset.h = p.half; el.dataset.f = p.f;
      el.style.setProperty("--fa", `${p.angle.toFixed(1)}deg`);
      el.style.setProperty("--fl", p.light.toFixed(3));
    } else if (el.dataset.h) {
      delete el.dataset.h; delete el.dataset.f;
      el.style.removeProperty("--fa"); el.style.removeProperty("--fl");
    }
  };

  /** Advances every moving cell and redraws only those; sleeps when the board is still. */
  const tick = (now: number) => {
    raf = 0;
    if (!alive || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    active.forEach((it) => { if (!advance(it.c, dt)) active.delete(it); write(it); });
    if (active.size) raf = requestAnimationFrame(tick); else last = 0;
  };
  /** Starts the frame loop if a flap is due and the tab is showing. */
  const kick = () => { if (!raf && alive && active.size && !document.hidden) raf = requestAnimationFrame(tick); };

  /** Puts every cell straight onto a character, no motion. */
  const put = (blank: boolean) => {
    active.clear();
    for (const it of items) { it.c.cur = blank ? " " : it.real; it.c.q.length = 0; it.c.t = 0; it.c.wait = 0; write(it); }
  };

  const board: Board = {
    reset: put,
    deal(delay = 0, fromBlank = false) {
      if (calm()) return put(false);
      if (fromBlank) put(true);
      items.forEach((it, i) => {
        send(it.c, it.real, delay + i * 0.034 + ((i * 37) % 7) * 0.008, i * 3);
        if (it.c.q.length) active.add(it);
      });
      kick();
    },
    flutter(i, delay = 0) {
      const it = items[i], now = performance.now();
      if (!it || calm() || now - it.hot < 700) return;
      if (flutter(it.c, delay)) { it.hot = now; active.add(it); kick(); }
    },
    ripple(delay = 0) { items.forEach((_, i) => board.flutter(i, delay + i * 0.03)); },
    settle: () => put(false),
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      hover?.removeEventListener("pointermove", onMove);
      for (const { el, g } of items) {
        delete g.dataset.a; delete g.dataset.b; delete el.dataset.h; delete el.dataset.f;
        el.style.removeProperty("--fa"); el.style.removeProperty("--fl");
      }
    },
  };

  /** A tab coming back resumes any flap that was falling when it was hidden. */
  const onVis = () => { if (!document.hidden) { last = 0; kick(); } };
  /** The cell under a moving mouse flutters (a box test per cell: a board is a handful of cells). */
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    for (let i = 0; i < items.length; i++) {
      const r = items[i].el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom) { board.flutter(i); return; }
    }
  };
  document.addEventListener("visibilitychange", onVis);
  hover?.addEventListener("pointermove", onMove, { passive: true });
  return board;
}

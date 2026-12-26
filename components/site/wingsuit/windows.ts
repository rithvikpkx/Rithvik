import { columns, freeSpot } from "@/lib/wingsuit/layout";
import { raise, windowEl } from "../windows/stack";
import { share } from "./scan";

/** Keeps the windows RAG is using in view: what it just opened comes to the front, and never on top of another window it
 *  opened a moment ago. Windows the visitor opened or placed stay where they are. */

const RECENT_MS = 90_000;
const mine = new Map<string, number>(); // windows RAG opened, and when

/** Call after RAG opened (or came back to) a window: raises it, then moves it clear of the others RAG is using. */
export function keepSeen(name: string) {
  const el = windowEl(name), now = performance.now();
  if (!el) return;
  const others = [...mine].filter(([n, t]) => n !== name && now - t < RECENT_MS && windowEl(n)).map(([n]) => windowEl(n)!);
  mine.delete(name); mine.set(name, now); // newest last
  raise(el);
  if (innerWidth <= 640) return; // a phone shows one sheet at a time
  if (others.every((o) => share(o) >= 0.8)) return;
  const dock = document.querySelector(".agent-bar")?.getBoundingClientRect();
  const area = { left: 12, top: 76, right: document.documentElement.clientWidth - 12, bottom: Math.min(innerHeight - 12, (dock?.top ?? innerHeight) - 12) };
  const rect = (e: Element) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  const set = (e: HTMLElement, s: { left: number; top: number; width?: number; height?: number }) => { e.style.left = `${s.left}px`; e.style.top = `${s.top}px`; if (s.width) e.style.width = `${s.width}px`; if (s.height) e.style.height = `${s.height}px`; };
  const free = freeSpot(area, others.map(rect), el.offsetWidth, el.offsetHeight, rect(el));
  if (free) { set(el, { left: free.left, top: free.top }); return; }
  const all = [...others.slice(-2), el], cols = columns(area, all.length); // no room at this size: side by side
  if (cols) all.forEach((e, i) => set(e, cols[i]));
}

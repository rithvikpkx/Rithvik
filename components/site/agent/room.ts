import type { Rect } from "@/lib/agent/visible";
import { bestSpot } from "@/lib/wingsuit/layout";
import { SPOTS, spotRect, type Spot } from "../windows/stack";

/** Keeps the chat off what RAG is showing: it floats, small, to the place that hides the least of it, and goes back to
 *  its dock once that is out of view or the visitor asks. A chat the visitor floated or moved themselves stays put. */

type Kit = { float: (spot: Spot) => void; dock: () => void };
let kit: Kit | null = null;
let ours = false; // the chat floats because RAG moved it
let held = false; // a walk is on: the chat stays aside from step to step
let off: (() => void) | null = null;
export const setRoom = (k: Kit | null) => { kit = k; ours = false; off?.(); };
/** The visitor moved, detached or docked the chat: it is where they want it. */
export const chatIsTheirs = () => { ours = false; off?.(); };

const PARTS = "h1,h2,h3,h4,h5,p,li,dt,dd,img,canvas,svg,a,button,input,textarea,figure";
/** Where the content of `el` is (its text, pictures and controls, not its padding), at most a few hundred boxes. */
function contentRects(el: Element): Rect[] {
  const own = el.matches(PARTS) ? [el] : [...el.querySelectorAll(PARTS)].filter((e) => !e.closest("[aria-hidden='true'], [data-win], .agent, .ws-layer") && !e.querySelector(PARTS)).slice(0, 300);
  return (own.length ? own : [el]).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 4 && r.height > 4).map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
}

/** Moves the docked chat aside when it would hide part of what is shown. `top`: it is about to be scrolled to the top of the
 *  page. Resolves true when the chat moved (it takes a few frames to get there). */
export async function makeRoom(target: Element | Element[] | null, top = false): Promise<boolean> {
  const chat = document.querySelector<HTMLElement>('.agent[data-open="true"]');
  const els = [target ?? []].flat().filter((e) => e.ownerDocument === document && !e.closest("[data-win], .agent")), el = els[0];
  if (!kit || !chat || !el || innerWidth <= 640 || (chat.dataset.detached === "true" && !ours)) return false;
  const head = document.querySelector(".ly-head")?.getBoundingClientRect().bottom ?? 0;
  const dy = top ? Math.max(0, head) - el.getBoundingClientRect().top : 0;
  const view = { left: 0, top: Math.max(0, head), right: document.documentElement.clientWidth, bottom: innerHeight };
  const now = chat.getBoundingClientRect();
  const best = bestSpot(els.flatMap(contentRects).map((r) => ({ ...r, top: r.top + dy, bottom: r.bottom + dy })), view, now,
    Object.fromEntries(SPOTS.map((s) => [s, spotRect(s, "small")])) as Record<Spot, Rect>, ours ? 0.3 : 0.05);
  watch(el);
  if (!best) return false;
  kit.float(best);
  ours = true;
  await new Promise((r) => setTimeout(r, 180));
  return true;
}
/** Moves the chat to one side whatever it covers (a control it still hides); a chat of the visitor's stays theirs. */
export function putAside(side: "left" | "right") {
  const theirs = document.querySelector<HTMLElement>(".agent")?.dataset.detached === "true" && !ours;
  kit?.float(side);
  ours = !theirs;
}
/** Floats a docked, open chat to the side: before a walk over the page starts (its controls take the dock's place), or
 *  for as long as `beside` is on screen. */
export function stepAside(beside?: Element) {
  const chat = document.querySelector<HTMLElement>('.agent[data-open="true"]');
  if (chat && chat.dataset.detached !== "true" && innerWidth > 640) putAside("right");
  if (beside) watch(beside);
}
/** Keeps the chat aside while a walk moves from one thing to the next; released, it goes back. */
export function holdRoom(on: boolean) { held = on; if (!on) giveBack(); }
/** Puts the chat back in its dock, if RAG is the one who floated it. */
export function giveBack() {
  off?.();
  if (!ours) return;
  ours = false;
  kit?.dock();
}
/** Gives the chat back once `el` has been scrolled out of view. */
function watch(el: Element) {
  off?.();
  let seen = false;
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) seen = true; else if (seen && !held) giveBack(); });
  io.observe(el);
  off = () => { io.disconnect(); off = null; };
}

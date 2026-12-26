import { PLAY } from "@/lib/play/games";
import { rateGate } from "@/lib/agent/operate";
import type { Diagram } from "@/lib/agent/diagram";
import { stopEra } from "../agent/stop";

/** The toy bus: how the agent operates the site's interactive parts. A toy (Darkroom, the record player, a game, the
 *  artboard) or the open project window registers named handlers while it is mounted; operate() runs one and returns
 *  the result line the agent speaks or shows. A toy that isn't mounted is opened in the Play window first, and the bus
 *  waits for it to register. One lock per target runs its actions in order. A module store like ../agent/cursor.ts
 *  (one bus per page). Several components may register different actions on the same target (the Whiteboard adds its
 *  drawing handlers to the artboard's), so handlers are kept per action, not per target. Arguments arrive already
 *  validated (lib/agent/controls.ts); each handler still re-checks what it uses, since the page trusts no frame. */

/** One action's handler: the validated flat arguments in, a short state line out ("Rejected: …" when it can't). */
export type Handler = (args: Record<string, string>) => string | Promise<string>;
/** What the bus needs from the site: opening a Play toy, and performance mode. */
export type BusHost = { openPlay: (id?: string) => void; setLite: (on: boolean) => void };

/** How long a toy that is opening has to register before the action gives up. */
const OPEN_WAIT_MS = 4000;
/** How long one handler may take (a record's first decode included) before the action is reported as failed. */
const ACT_WAIT_MS = 10_000;
const TOYS = new Set(PLAY.map((p) => p.id));
const handlers = new Map<string, Map<string, Handler>>();
/** Notes how a toy is set right before `action`; the result puts it back that way (it throws when it can't). */
export type Keep = (action: string) => () => unknown;
const keeps = new Map<string, Keep>();
const waiters = new Set<() => void>();
const locks = new Map<string, Promise<unknown>>();
/** Look and performance-mode changes the agent makes: at most one every 3 s and three in 10 s, so the page never flashes. */
const lookGate = rateGate();

/** Whether the agent may change the look or performance mode right now (records the change when it may). */
export const lookAllowed = () => lookGate(Date.now());
/** Waits (at most `ms`) for the agent's next allowed look change and takes it; false when it stays too soon, or the
 *  visitor said stop meanwhile. A visitor who
 *  asks for two looks in a row gets both, a beat apart, instead of a refusal. */
export async function lookTurn(ms = 3500): Promise<boolean> {
  const mine = stopEra();
  for (const end = Date.now() + ms; ;) {
    if (mine !== stopEra()) return false;
    if (lookAllowed()) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 150));
  }
}
/** The refusal for a look change that came too soon, worded for the agent to relay. */
export const LOOK_WAIT = "Rejected: the look just changed. Wait a few seconds before changing it again.";

/** Adds `target`'s named handlers and returns the function that removes exactly those (a remount's newer handlers stay).
 *  `keep` is what "undo" uses to put the toy back. */
export function register(target: string, hs: Record<string, Handler>, keep?: Keep): () => void {
  const m = handlers.get(target) ?? new Map<string, Handler>();
  handlers.set(target, m);
  for (const [action, h] of Object.entries(hs)) m.set(action, h);
  if (keep) keeps.set(target, keep);
  waiters.forEach((w) => w());
  return () => {
    for (const [action, h] of Object.entries(hs)) if (m.get(action) === h) m.delete(action);
    if (!m.size && handlers.get(target) === m) handlers.delete(target);
    if (keeps.get(target) === keep) keeps.delete(target);
  };
}

/** How `target` is set now, as the way to put it back; null when the toy can't say. A toy closed since took its state
 *  with it: there is nothing left to put back (false). */
function keepAs(target: string, action: string): (() => unknown) | null {
  const back = keeps.get(target)?.(action);
  return back ? () => (keeps.has(target) ? back() : false) : null;
}
/** The same for the toy that is open, before one of its own buttons is pressed. */
export const keepNow = (): (() => unknown) | null => { const t = [...keeps.keys()].at(-1); return t ? keepAs(t, "") : null; };

/** Whether `target` has registered `action` (or anything, without one). */
export const registered = (target: string, action?: string) => (action ? !!handlers.get(target)?.has(action) : !!handlers.get(target)?.size);

/** Resolves true once `target` registers `action`, or false after `ms`. */
function whenRegistered(target: string, action: string, ms: number): Promise<boolean> {
  if (registered(target, action)) return Promise.resolve(true);
  return new Promise((done) => {
    const check = () => { if (registered(target, action)) finish(true); };
    const timer = setTimeout(() => finish(false), ms);
    const finish = (ok: boolean) => { clearTimeout(timer); waiters.delete(check); done(ok); };
    waiters.add(check);
  });
}

/** Runs one action: performance mode through the host; a toy is brought up in the Play window (opened and waited for
 *  when it isn't mounted); the project window must already be open. Failures come back as "Rejected: …"; a handler or
 *  host that throws is turned into one by operate(). `undo` gets the way back of an action that worked, if the toy has one. */
async function run(target: string, action: string, args: Record<string, string>, host: BusHost, undo?: (back: () => unknown) => void): Promise<string> {
  if (target === "site") {
    if (action !== "performance") return `Rejected: the page has no action "${action}".`;
    const on = args.on === "true";
    if (document.documentElement.classList.contains("lite") === on) return `Performance mode is already ${on ? "on" : "off"}.`;
    if (!lookAllowed()) return LOOK_WAIT;
    host.setLite(on);
    return on ? "Performance mode on: motion and shaders rest, the page is lighter." : "Performance mode off: full motion is back.";
  }
  if (TOYS.has(target)) {
    // reading a toy's state never opens or moves anything; every other action brings the toy up first
    if (action === "state") { if (!registered(target, action)) return `${PLAY.find((p) => p.id === target)?.name ?? target} isn't open right now.`; }
    else {
      host.openPlay(target); // opens the Play window on this toy, or brings it to the front on its tab
      if (!(await whenRegistered(target, action, OPEN_WAIT_MS))) return "Rejected: the toy didn't open.";
    }
  } else if (!registered(target, action)) {
    return target === "case" ? "Rejected: no project window is open. Open one with open_project first." : `Rejected: ${target} can't ${action} right now.`;
  }
  // the toy may have unmounted while it opened; a handler that never settles must not hold the target's lock forever
  const h = handlers.get(target)?.get(action);
  if (!h) return "Rejected: the toy closed before it could act.";
  const back = undo && action !== "state" ? keepAs(target, action) : null;
  let timer = 0;
  const late = new Promise<string>((done) => { timer = window.setTimeout(() => done("Rejected: the toy didn't answer in time."), ACT_WAIT_MS); });
  try {
    const r = await Promise.race([Promise.resolve(h(args)), late]);
    if (back && !r.startsWith("Rejected")) undo!(back);
    return r;
  } finally {
    clearTimeout(timer);
  }
}

/** A sketch on the board: reveal(n) shows its first n boxes, with the title and every arrow whose two ends show. */
export type Sketch = { reveal: (n: number) => void };
/** The board tells whoever narrates a sketch that it went (removed, replaced or the board cleared). */
export type SketchHooks = { onGone?: () => void };
/** The artboard's surface for RAG's whiteboard sketches (lib/agent/diagram), typed because a diagram is structured, not
 *  flat arguments. draw places a sketch beside the visitor's drawing, replacing an earlier sketch; clearSketch removes
 *  it and returns how many elements went. Neither ever touches the visitor's own elements. */
export type Sketcher = { draw: (d: Diagram, hooks?: SketchHooks) => Sketch; clearSketch: () => number };
let sketcher: Sketcher | null = null;

/** The artboard registers its sketcher while mounted; returns the unregister (a remount's newer one stays). */
export function registerSketcher(s: Sketcher): () => void {
  sketcher = s;
  waiters.forEach((w) => w());
  return () => { if (sketcher === s) sketcher = null; };
}

/** Opens the artboard in the Play window and resolves its sketcher once registered, or null after `ms` (the Excalidraw
 *  chunk failed to load, or the board never mounted). */
export function openSketcher(host: BusHost, ms: number): Promise<Sketcher | null> {
  host.openPlay("artboard");
  if (sketcher) return Promise.resolve(sketcher);
  return new Promise((done) => {
    const check = () => { if (sketcher) finish(sketcher); };
    const timer = setTimeout(() => finish(null), ms);
    const finish = (s: Sketcher | null) => { clearTimeout(timer); waiters.delete(check); done(s); };
    waiters.add(check);
  });
}

/** Operates `target`: actions on one target run one after another (each waits for the last), different targets in parallel.
 *  Never rejects: anything that throws (a handler, the host) comes back as "Rejected: …". */
export function operate(target: string, action: string, args: Record<string, string>, host: BusHost, undo?: (back: () => unknown) => void): Promise<string> {
  const prev = locks.get(target) ?? Promise.resolve(), mine = stopEra();
  const next = prev.then(() => (mine === stopEra() ? run(target, action, args, host, undo) : "Rejected: the visitor said stop.")).catch((err: unknown) => {
    console.warn("[bus]", target, action, err);
    return "Rejected: that action failed on the page.";
  });
  locks.set(target, next);
  void next.finally(() => { if (locks.get(target) === next) locks.delete(target); });
  return next;
}

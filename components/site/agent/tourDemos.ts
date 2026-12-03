import { DESIGN_KEY } from "@/lib/designs/registry";
import { TOUR_FEATURES, TOUR_PRESET, isTourDemo, isTourFeature, type TourDemo, type TourFeature } from "@/lib/agent/tour-features";
import type { TourStep } from "@/lib/agent/tour";
import { lookAllowed, operate, registered, type BusHost } from "../play/bus";
import { pointAsync } from "./cursor";

/** The full tour's show-and-tell on the page (lib/agent/tour-features.ts): a "feature" stop points at part of RAG's
 *  UI, a "demo" stop switches the look or runs a Darkroom preset through the toy bus, and an "undo" stop takes that
 *  back. Whatever a demo changed is undone by its undo stop, or when the tour ends however it ends (finished, stopped,
 *  voice gone), so the visitor is left with their own look and no window they didn't open. A demo never runs over
 *  the visitor's own Play window (their drawing, their photo, their game): it is described instead. */

/** What the demos need from the page (a slice of TourHost). */
export type DemoHost = BusHost & {
  /** The look in use, the looks on offer and a quiet switch (absent where the site has no switcher). */
  looks?: () => { current: string; offered: { id: string; name: string }[]; set: (id: string) => void } | null;
  closeLayer: (kind: "play") => void;
};

/** How long a pointed-at element keeps its ring (the .agent-hl animation in agent.css). */
const RING_MS = 1600;

/** The first visible element of a feature, or null (the panel is closed, or the feature has nothing on screen). */
function featureEl(f: TourFeature): HTMLElement | null {
  for (const sel of TOUR_FEATURES[f]) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) return el;
    }
  }
  return null;
}

/** Points at a feature: the RAG cursor glides there (not when calm) and a ring pulses on it. Nothing to point at is fine. */
async function pointAt(f: string | undefined, alive: () => boolean) {
  const el = isTourFeature(f) ? featureEl(f) : null;
  if (!el) return;
  await pointAsync(el, alive);
  if (!alive()) return;
  el.classList.remove("agent-hl");
  void el.offsetWidth; // restarts the ring on an element pointed at twice
  el.classList.add("agent-hl");
  setTimeout(() => el.classList.remove("agent-hl"), RING_MS);
}

/** Writes the design cookie back to `look` as the page goes away mid-demo: a reload must not keep the demo's look,
 *  and the switcher's own persist runs inside an async switch that a closing page never finishes. Not once `mine`
 *  says the visitor picked another look meanwhile: that pick is already saved, and theirs to keep. */
function keepLook(look: string, mine: () => boolean): () => void {
  const onHide = () => {
    if (mine()) return;
    document.cookie = `${DESIGN_KEY}=${look}; path=/; max-age=31536000; samesite=lax`;
    try { localStorage.setItem(DESIGN_KEY, look); } catch { /* the cookie is what the server reads */ }
  };
  addEventListener("pagehide", onHide);
  return () => removeEventListener("pagehide", onHide);
}

/** One tour's demos. `look` is the look the look demo switches to (chosen when the tour starts, so the line names it). */
export function tourDemos(host: DemoHost, look: { id: string; name: string } | null) {
  const pending = new Map<TourDemo, () => Promise<void>>();

  /** Runs one demo; false when it can't (the line falls back to its description). Running one that is still
   *  showing (the visitor went back a stop) leaves it as it is. */
  async function run(d: TourDemo): Promise<boolean> {
    if (pending.has(d)) return true;
    if (d === "look") {
      const lk = host.looks?.();
      if (!lk || !look || lk.current === look.id || !lk.offered.some((o) => o.id === look.id) || !lookAllowed()) return false;
      const from = lk.current;
      // the look on screen is neither the demo's nor the one it replaced: the visitor picked it
      const unhide = keepLook(from, () => { const c = host.looks?.()?.current; return !!c && c !== look.id && c !== from; });
      // restored only while the demo's look still shows: a look the visitor picked meanwhile is theirs to keep
      pending.set(d, async () => { unhide(); const now = host.looks?.(); if (now?.current === look.id) now.set(from); });
      lk.set(look.id);
      return true;
    }
    // the visitor's own Play window (a drawing, their photo, a game) is never taken over
    if (registered("darkroom") || document.querySelector('[data-win="play"]')) return false;
    let win: Element | null = null; // the Play window the demo opened, once it has
    const going = operate("darkroom", "preset", { name: TOUR_PRESET }, host).then((r) => { win = document.querySelector('[data-win="play"]'); return r; });
    pending.set(d, async () => {
      await going; // a Darkroom still opening must not stay open after its undo
      // the visitor closed the demo's window and opened Play again, or moved it on to another toy: theirs now
      if (!win || document.querySelector('[data-win="play"]') !== win || !registered("darkroom")) return;
      // "on your photo" is stackLine's wording (lib/agent/controls.ts) once the visitor loaded their own picture
      if ((await operate("darkroom", "state", {}, host)).includes("on your photo")) return;
      host.closeLayer("play");
    });
    return !(await going).startsWith("Rejected");
  }

  /** Takes one demo back; false when there was nothing to undo (it never ran, or is already undone). */
  async function undo(d: TourDemo): Promise<boolean> {
    const f = pending.get(d);
    if (!f) return false;
    pending.delete(d);
    await f();
    return true;
  }

  return {
    /** Acts out a feature, demo or undo stop. A demo or undo that had nothing to do speaks its `alt` line instead. */
    async act(s: TourStep, alive: () => boolean) {
      await pointAt(s.action === "feature" ? s.target : s.at, alive);
      if (s.action === "feature" || !isTourDemo(s.target) || !alive()) return;
      const did = s.action === "demo" ? await run(s.target) : await undo(s.target);
      if (!did && s.alt) s.line = s.alt; // the driver's own copy of the step: the line is read after the action
    },
    /** Undoes every demo still showing (the tour ended, however it ended). */
    undoAll() {
      for (const f of pending.values()) void f();
      pending.clear();
    },
  };
}
export type TourDemos = ReturnType<typeof tourDemos>;

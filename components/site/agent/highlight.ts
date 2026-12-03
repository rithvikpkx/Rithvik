/** Scrolls a cited element into view and gives it a soft, fading accent ring (`.agent-hl`, agent.css).
 *  Navigation only, so no confirmation: the visitor undoes it by scrolling. Ported from the old
 *  lib/scroll-highlight.ts. The decision of whether to auto-scroll lives in lib/agent/highlight.ts. */

const HL_MS = 1600; // matches the agent-hl animation
let active: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
/** Anchors a design may not carry, and the section that holds them. */
const FALLBACK: Record<string, string> = { education: "experience" };

/** True on phones, where the open agent panel covers most of the page: anything that scrolls the page closes it
 *  first, or the scroll happens out of sight. Matches the panel's 640px breakpoint in agent.css. */
export const panelCoversPage = () => matchMedia("(max-width: 640px)").matches;

/** Returns false when the element (and its fallback) isn't in the current design. */
export function scrollAndHighlight(id: string): boolean {
  const el = document.getElementById(id) ?? (FALLBACK[id] ? document.getElementById(FALLBACK[id]) : null);
  if (!el) return false;
  if (active) { clearTimeout(active.timer); active.el.classList.remove("agent-hl"); }
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  // Next frame so re-highlighting the same element restarts the fade.
  requestAnimationFrame(() => {
    el.classList.add("agent-hl");
    active = { el, timer: setTimeout(() => { el.classList.remove("agent-hl"); active = null; }, HL_MS) };
  });
  return true;
}

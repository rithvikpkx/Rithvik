import { openWindows, pageUpdate, type PageContext } from "@/lib/agent/context";
import { think } from "./live";
import { chatCover } from "./visible";
import { sweeping, windows } from "../wingsuit/scan";

/** The page-context feed: while voice mode is live, keeps the session told what the visitor is looking at (section in
 *  view, open case sheet, design, open windows, how much of the page the chat panel covers) so "what am I looking at?" and "tell me more about this" work by voice.
 *  It sends allow-listed ids only (lib/agent/context pageUpdate), never DOM text or the selection, through
 *  think("page", …), which coalesces, rate-limits and holds updates while the session rests. Triggers: scrolling
 *  (debounced), a design or palette switch, and pageFeed.poke() when an overlay opens or closes. */

const SCROLL_MS = 1200; // scrolling settles this long before the section is read
const POKE_MS = 300;    // a window that just opened mounts over the next frames

let poke: (() => void) | null = null;

/** Starts the feed; `get` reads the page context (design, case sheet, section) at send time. Returns the stop. */
export function startPageFeed(get: () => PageContext | undefined): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    if (sweeping()) { later(POKE_MS); return; } // a look switch hides what covers what
    const c = get();
    const text = c ? pageUpdate({ ...c, windows: openWindows(), chat: chatCover(), covered: windows() }) : "";
    if (text) think("page", text);
  };
  const later = (ms: number) => { clearTimeout(t); t = setTimeout(send, ms); };
  const onScroll = () => later(SCROLL_MS);
  addEventListener("scroll", onScroll, { passive: true });
  const looks = new MutationObserver(() => later(POKE_MS));
  looks.observe(document.documentElement, { attributes: true, attributeFilter: ["data-design", "data-theme"] });
  poke = () => later(POKE_MS);
  return () => {
    clearTimeout(t);
    removeEventListener("scroll", onScroll);
    looks.disconnect();
    poke = null;
  };
}

/** Hooks for the rest of the page: poke() after an overlay or window changes (a no-op while the feed is off). */
export const pageFeed = { poke: () => poke?.() };

/** The resume walk's highlight inside the resume's own document (the same-origin frame showing /resume.html): which
 *  blocks of the page are lines of the resume, and one ring laid over the blocks a step points at. The page's own
 *  elements are never restyled, and the ring is placed through the style object, so the frame's no-script sandbox and
 *  its CSP are untouched. */

const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6";

/** The lines under `root` (the resume page's body, or a section of the site) as rendered: every paragraph, bullet and heading that holds text and no other
 *  block, in reading order (resume-walk's alignLines pairs them with the numbered lines). */
export function leafBlocks(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(BLOCKS)].filter((el) => !el.querySelector(BLOCKS) && (el.textContent ?? "").trim() !== "");
}

/** The ring over the active step: `point` moves it to a set of blocks and scrolls them into view (no blocks hides it),
 *  its right edge kept clear of the `avoid` blocks beside them (a graduation date in the right-hand column),
 *  `pulse` makes it breathe while the walk narrates, `remove` takes it out of the page. */
export type Glow = { point: (els: readonly HTMLElement[], calm: boolean, avoid?: readonly HTMLElement[]) => void; pulse: (on: boolean) => void; remove: () => void };

// A highlighter's yellow, not the look's accent: the resume is black on white paper in every look, and an accent
// picked for a dark theme can vanish on it. Multiplied, so the text under it stays black.
const FILL = "rgba(255, 214, 10, .3)";
const EDGE = "0 0 0 1.5px rgba(214, 158, 0, .85), 0 0 18px rgba(255, 196, 0, .45)";
const SLIDE = "320ms cubic-bezier(.23, 1, .32, 1)";

/** Adds the (hidden) ring to a resume document; null when the document has no page to draw on. */
export function mountGlow(doc: Document): Glow | null {
  const win = doc.defaultView;
  if (!doc.body || !win) return null;
  // a zero-size layer at the page's corner: the ring is placed inside it, so its offsets are measured from wherever
  // absolute boxes start in this document (a positioned <body> would shift them)
  const layer = doc.createElement("div"), ring = doc.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  ring.dataset.walkRing = ""; // what Wingsuit's clone rests on (../agent/resumeWalk)
  Object.assign(layer.style, { position: "absolute", left: "0", top: "0", width: "0", height: "0", pointerEvents: "none" });
  Object.assign(ring.style, { position: "absolute", display: "none", borderRadius: "6px", background: FILL, mixBlendMode: "multiply", boxShadow: EDGE, pointerEvents: "none" });
  layer.appendChild(ring);
  doc.body.appendChild(layer);
  let els: readonly HTMLElement[] = [], shy: readonly HTMLElement[] = [];
  /** Where a block's words are (the block itself can be as wide as the page). */
  const words = (e: HTMLElement) => { const r = doc.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  let beat: Animation | null = null;

  /** Fits the ring around the current blocks; returns their box in the frame's viewport, or null when there are none. */
  const fit = (): { top: number; height: number } | null => {
    if (!els.length) { ring.style.display = "none"; return null; }
    const rs = els.map((e) => e.getBoundingClientRect()), o = layer.getBoundingClientRect();
    const left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
    const bottom = Math.max(...rs.map((r) => r.bottom));
    const beside = shy.map(words).filter((r) => r.width && r.bottom > top + 2 && r.top < bottom - 2 && r.left > left + 40).map((r) => r.left - 16);
    const right = Math.min(Math.max(...rs.map((r) => r.right)), ...beside);
    // the window zooms the page to fit (fitResumeFrame): rects come back zoomed, and the ring's own styles get zoomed again
    const z = Number(doc.documentElement.style.zoom) || 1;
    Object.assign(ring.style, { display: "block", left: `${(left - o.left) / z - 6}px`, top: `${(top - o.top) / z - 3}px`, width: `${(right - left) / z + 12}px`, height: `${(bottom - top) / z + 6}px` });
    return { top, height: bottom - top };
  };
  const refit = () => { fit(); };
  win.addEventListener("resize", refit); // the window was resized: the page reflowed under the ring

  return {
    point(next, calm, avoid = []) {
      const first = ring.style.display === "none";
      els = next;
      shy = avoid;
      // the ring slides from one part to the next; it appears in place, and never animates in calm mode
      ring.style.transition = calm || first ? "none" : ["left", "top", "width", "height"].map((p) => `${p} ${SLIDE}`).join(", ");
      const box = fit();
      if (!box) return;
      // centred when the part fits the frame, else from its top. The frame's own page is scrolled (scrollIntoView
      // would move the site behind the window too).
      const vh = win.innerHeight, to = win.scrollY + (box.height >= vh ? box.top - 12 : box.top - (vh - box.height) / 2);
      win.scrollTo({ top: Math.max(0, to), behavior: calm ? "auto" : "smooth" });
    },
    pulse(on) {
      beat?.cancel();
      beat = on && els.length && ring.animate ? ring.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 1600, direction: "alternate", iterations: Infinity, easing: "ease-in-out" }) : null;
    },
    remove() {
      win.removeEventListener("resize", refit);
      beat?.cancel();
      layer.remove();
    },
  };
}

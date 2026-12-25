/** The visitor's own pointer while Wingsuit is around: the system-style shape with a crisp outline in the look's accent.
 *  None = off, solid = ready, dashed = a clone is out working. It is a real cursor image (CSS `cursor`), so the outline
 *  can never trail a moving mouse. Drawn once per accent and state; touch screens have no pointer and skip all of it. */

/** The arrow, shared with the clone (./flight) so both are exactly the same drawing. */
export const ARROW = "M3 2v18.2l4.3-4 2.9 6.9 3.2-1.4-2.9-6.7h6.1z";
const HAND = "M6 14V4a2 2 0 0 1 4 0v5.5a2 2 0 0 1 4-.4a2 2 0 0 1 4 .9a2 2 0 0 1 4 1v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L6 14.9z";
const KNUCKLES = "M10 9.5v2M14 9.5v2M18 10.2v1.6";

type State = "off" | "ready" | "away";
let state: State = "off";
let looks: MutationObserver | null = null;
const cache = new Map<string, string>(); // accent + state + shape → CSS value

/** One cursor as a CSS value, at 1x and 2x. */
function image(shape: "arrow" | "hand", accent: string, away: boolean): string {
  const key = `${shape}|${accent}|${away}`, hit = cache.get(key);
  if (hit) return hit;
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent); // macOS arrows are black with a white edge, others the reverse
  const urls = [1, 2].map((k) => {
    const c = document.createElement("canvas");
    c.width = c.height = 32 * k;
    const g = c.getContext("2d")!;
    g.scale(k, k);
    g.lineJoin = "round";
    const line = (p: Path2D, w: number, color: string, dash: number[] = []) => { g.setLineDash(dash); g.lineCap = dash.length ? "butt" : "round"; g.lineWidth = w; g.strokeStyle = color; g.stroke(p); };
    const gap = away ? [3.6, 3.2] : [];
    if (shape === "arrow") {
      const p = new Path2D(ARROW);
      g.translate(2, 2);
      line(p, 5.4, accent, gap); line(p, 2.6, mac ? "#fff" : "#000");
      g.fillStyle = mac ? "#000" : "#fff"; g.fill(p);
    } else {
      const p = new Path2D(HAND);
      g.translate(3, 3);
      line(p, 5.2, accent, gap); line(p, 2.4, "#fff");
      g.fillStyle = "#fff"; g.fill(p);
      line(p, 1.2, "#000"); line(new Path2D(KNUCKLES), 1.1, "#000");
    }
    return `url(${c.toDataURL()}) ${k}x`;
  });
  const css = `-webkit-image-set(${urls.join(",")}) ${shape === "arrow" ? "5 4, auto" : "11 5, pointer"}`;
  cache.set(key, css);
  return css;
}

/** Paints the current state in the current look's accent. */
function paint() {
  const html = document.documentElement;
  html.classList.toggle("ws-on", state !== "off");
  if (state === "off") return;
  const accent = getComputedStyle(document.querySelector(".agent") ?? html).getPropertyValue("--ui-accent").trim() || "#0969da";
  html.style.setProperty("--ws-cur", image("arrow", accent, state === "away"));
  html.style.setProperty("--ws-hand", image("hand", accent, state === "away"));
}

/** Shows a state; a look switch while it is on repaints in the new accent. */
export function setPointer(next: State) {
  if (next === state || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  state = next;
  paint();
  if (state === "off") { looks?.disconnect(); looks = null; return; }
  if (looks) return;
  looks = new MutationObserver(() => requestAnimationFrame(paint)); // after the new look's CSS applies
  looks.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

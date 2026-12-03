/* Ink Ripple: the case sheet's project-to-project transition. The new project ripples in from the click point: a ragged
 * wavefront sweeps out across the window, ahead of it the old project, behind it the new one, and a band of the new
 * content right at the front is bent and split into red/green/blue (an SVG displacement + channel-offset filter), with
 * a stroke of wet ink riding the edge and a few damped rings trailing inside. No WebGL (the page owns the one
 * context): two DOM copies, clip-path paths and one small SVG. The loop runs only for the ~1s of the sweep.
 * A look opts out with `--fx-ink-ripple: off` on :root; lite and reduced motion get a plain crossfade. */
import { annulusPath, discPath, farthest, rippleAt, ringPoints, subpath, trailing } from "@/lib/fx/ink";

const NS = "http://www.w3.org/2000/svg";
const DUR = 1.05; // seconds for the front to clear the window
let uid = 0;

/** True when motion should stay calm: performance mode, reduced motion, or the look opted out of the effect. */
export function inkCalm(): boolean {
  const root = document.documentElement;
  return root.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches
    || getComputedStyle(root).getPropertyValue("--fx-ink-ripple").trim() === "off";
}

/** A static, inert copy of the case body: ids and edit hooks stripped so it never collides with the live tree. */
export function snapshot(body: HTMLElement): HTMLElement {
  const c = body.cloneNode(true) as HTMLElement;
  for (const el of [c, ...Array.from(c.querySelectorAll<HTMLElement>("[id],[data-edit],[tabindex]"))]) {
    el.removeAttribute("id"); el.removeAttribute("data-edit"); el.removeAttribute("tabindex");
  }
  c.removeAttribute("aria-labelledby");
  c.setAttribute("aria-hidden", "true");
  c.setAttribute("inert", "");
  return c;
}

/** Pins a copy exactly over the live body (same offset box inside the window), out of flex flow and the hit test. */
function pin(copy: HTMLElement, body: HTMLElement) {
  Object.assign(copy.style, {
    position: "absolute", inset: "auto", margin: "0", flex: "none", pointerEvents: "none",
    left: `${body.offsetLeft}px`, top: `${body.offsetTop}px`, width: `${body.offsetWidth}px`, height: `${body.offsetHeight}px`,
  });
}

/** Creates an SVG element with attributes. */
function svg<K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(at)) el.setAttribute(k, String(v));
  return el;
}

/** Plays the transition. `body` already shows the new project (scrolled to the top); `old` is the snapshot taken
 *  before the swap and `oldScroll` where it was scrolled to; (x, y) is the click point in the body's own px.
 *  Returns a function that ends it at once (a second click, the window closing). */
export function playInk(body: HTMLElement, old: HTMLElement, oldScroll: number, x: number, y: number): () => void {
  const host = body.parentElement;
  if (!host) return () => {};
  pin(old, body);
  let raf = 0, done = false;
  const extra: Element[] = [old];

  /** Removes every layer and the clip; safe to call twice. */
  const stop = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    for (const el of extra) el.remove();
    body.style.removeProperty("clip-path");
  };

  if (inkCalm()) {
    // the designed still: the old project simply fades off the new one
    host.insertBefore(old, body.nextSibling);
    old.scrollTop = oldScroll;
    old.style.transition = "opacity 220ms ease";
    raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { old.style.opacity = "0"; }); });
    const t = window.setTimeout(stop, 280);
    return () => { clearTimeout(t); stop(); };
  }

  const W = body.offsetWidth, H = body.offsetHeight;
  const wv = Math.max(18, Math.min(W, H) * 0.075); // the wavelength the band and rings are measured in
  const reach = farthest(x, y, W, H);
  const seed = (uid++ % 7) + Math.random();
  // the colour fringe splits along the way the wave travels across the window
  const dx = W / 2 - x, dy = H / 2 - y, dl = Math.hypot(dx, dy) || 1, ux = dl < 20 ? 1 : dx / dl, uy = dl < 20 ? 0 : dy / dl;

  host.insertBefore(old, body); // beneath the live body: what the front has not reached yet
  old.scrollTop = oldScroll;

  // the band: a second copy of the new project, bent and colour-split, shown only in a ring right at the front
  const band = snapshot(body);
  pin(band, body);
  const fid = `ink-fx-${uid}`;
  band.style.filter = `url(#${fid})`;
  host.insertBefore(band, body.nextSibling);
  band.scrollTop = 0;
  extra.push(band);

  // the overlay: the filter's defs, the trailing rings, the wet ink at the front and its fringe
  const over = svg("svg", { class: "ink-over", "aria-hidden": "true", width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  Object.assign(over.style, { left: `${body.offsetLeft}px`, top: `${body.offsetTop}px` });
  const filter = svg("filter", { id: fid, x: "-10%", y: "-10%", width: "120%", height: "120%", "color-interpolation-filters": "sRGB" });
  const turb = svg("feTurbulence", { type: "fractalNoise", baseFrequency: `${(1.6 / wv).toFixed(4)} ${(2.4 / wv).toFixed(4)}`, numOctaves: 2, seed: Math.round(seed * 97), result: "n" });
  const disp = svg("feDisplacementMap", { in: "SourceGraphic", in2: "n", scale: 0, xChannelSelector: "R", yChannelSelector: "G", result: "d" });
  const red = svg("feColorMatrix", { in: "d", type: "matrix", values: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "r" });
  const offR = svg("feOffset", { in: "r", dx: 0, dy: 0, result: "r2" });
  const green = svg("feColorMatrix", { in: "d", type: "matrix", values: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "g" });
  const blue = svg("feColorMatrix", { in: "d", type: "matrix", values: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0", result: "b" });
  const offB = svg("feOffset", { in: "b", dx: 0, dy: 0, result: "b2" });
  const mixRG = svg("feBlend", { in: "r2", in2: "g", mode: "screen", result: "rg" });
  const mixB = svg("feBlend", { in: "rg", in2: "b2", mode: "screen" });
  filter.append(turb, disp, red, offR, green, blue, offB, mixRG, mixB);
  const defs = svg("defs");
  defs.append(filter);
  const rings = [0, 1, 2].map(() => svg("path", { class: "ink-ring" }));
  const ink = svg("path", { class: "ink-front" });
  const fr = svg("path", { class: "ink-fringe ink-r" });
  const fc = svg("path", { class: "ink-fringe ink-c" });
  const glint = svg("path", { class: "ink-glint" });
  over.append(defs, ...rings, ink, fr, fc, glint);
  host.insertBefore(over, band.nextSibling);
  extra.push(over);

  let p = 0, t = 0, last = 0;
  /** One frame: advance the sweep, then rewrite the clips, the filter strength and the strokes. */
  const frame = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; // a hidden tab resumes where it paused
    last = now; t += dt; p += dt / DUR;
    if (p >= 1) { stop(); return; }
    const { r, k } = rippleAt(p, reach, wv), amp = wv * 0.55;
    body.style.clipPath = `path("${discPath(x, y, r - wv * 0.35, amp, t, seed)}")`;
    band.style.clipPath = `path(evenodd, "${annulusPath(x, y, r - wv * 0.95, r + wv * 0.14, amp, t, seed)}")`;
    disp.setAttribute("scale", (wv * 0.7 * k).toFixed(1));
    const f = (2 + wv * 0.16) * k;
    offR.setAttribute("dx", (ux * f).toFixed(2)); offR.setAttribute("dy", (uy * f).toFixed(2));
    offB.setAttribute("dx", (-ux * f).toFixed(2)); offB.setAttribute("dy", (-uy * f).toFixed(2));
    const tr = trailing(r - wv * 0.2, wv, k);
    rings.forEach((el, i) => {
      const ring = tr[i];
      if (!ring) { el.setAttribute("d", ""); return; }
      el.setAttribute("d", subpath(ringPoints(x, y, ring.r, amp * 0.8, t + i * 0.4, seed)));
      el.style.opacity = ring.a.toFixed(3);
    });
    const front = subpath(ringPoints(x, y, r, amp, t, seed));
    ink.setAttribute("d", front); ink.style.opacity = (0.55 * k).toFixed(3); ink.style.strokeWidth = (wv * 0.24).toFixed(1);
    for (const [el, s] of [[fr, 1], [fc, -1]] as const) {
      el.setAttribute("d", front);
      el.setAttribute("transform", `translate(${(ux * f * 0.6 * s).toFixed(2)} ${(uy * f * 0.6 * s).toFixed(2)})`);
      el.style.opacity = (0.6 * k).toFixed(3);
    }
    glint.setAttribute("d", subpath(ringPoints(x, y, r - wv * 0.3, amp, t, seed))); glint.style.opacity = (0.5 * k).toFixed(3);
    raf = requestAnimationFrame(frame);
  };
  frame(performance.now()); // paint the first state before the browser's first frame, so the swap never flashes
  return stop;
}

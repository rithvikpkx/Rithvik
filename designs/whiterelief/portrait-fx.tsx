"use client";
// Liquid Reveal, White Relief's portrait effect. A click casts the photo in plaster: a white, side-lit relief of the
// face (luminance as height, lit by an SVG diffuse light). A drop of glaze lands where the click was and follows the
// pointer over the cast as a gooey metaball (blob.ts: a leader, a lagging tail that necks and pinches off droplets),
// and wherever it lies the colour comes back, glazed: the photo's own colours, richer, run through a cobalt to
// terracotta to cream glaze. The liquid has a glossy lip, a dark rim and a soft contact shadow on the plaster. With
// the pointer gone it drifts home over the face and stops. There is no second photo: both treatments are SVG filters
// on the one portrait, and the blob is plain SVG circles (one rAF, only while it moves). Nothing loads before the
// first click; a second click lifts the cast away. Calm: one still pose, no loop.
import { useEffect, useRef } from "react";
import PhotoFx, { PHOTO_SRC } from "@/components/site/kinetic/PhotoFx";
import { REST, SLOTS, blobAt, circles, stepBlob, stillBlob, type Blob, type Pt } from "./blob";
import "./fx.css";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
const GREY = ".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0";
const HEIGHT = "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .2126 .7152 .0722 0 0"; // brightness becomes the surface's height
const FRESH = 1500; // ms: a press this recent is where the drop lands

/** The cast: brightness as height under a raking light, multiplied over a lifted grey so the features still read,
 *  then warmed to plaster. */
const CAST = <>
  <feColorMatrix in="SourceGraphic" type="matrix" values={GREY} result="g" />
  <feGaussianBlur in="g" stdDeviation=".45" result="gb" />
  <feColorMatrix in="gb" type="matrix" values={HEIGHT} result="h" />
  <feDiffuseLighting in="h" surfaceScale="3" diffuseConstant="1.06" lightingColor="#FFF8EE" result="lit">
    <feDistantLight azimuth="-55" elevation="58" />
  </feDiffuseLighting>
  <feComponentTransfer in="gb" result="tone">
    <feFuncR type="linear" slope=".42" intercept=".56" /><feFuncG type="linear" slope=".42" intercept=".56" /><feFuncB type="linear" slope=".42" intercept=".56" />
  </feComponentTransfer>
  <feComposite in="lit" in2="tone" operator="arithmetic" k1=".9" k2=".14" k3="0" k4=".05" result="c" />
  <feColorMatrix in="c" type="matrix" values="1 0 0 0 0 0 .985 0 0 0 0 0 .955 0 0 0 0 0 1 0" />
</>;

/** One set of blob circles (drawn twice: once as the reveal's mask, once for the liquid's gloss). */
function Beads({ className, filter }: { className: string; filter: string }) {
  return <g className={`wr-pfx-bead ${className}`} fill="#fff" filter={filter}>{Array.from({ length: SLOTS }, (_, i) => <circle key={i} cx="50" cy="50" r="0" />)}</g>;
}

/** The plaster cast with a drop of glaze that reveals the colour, over the hero photo. */
export default function WhiteReliefPortrait({ on }: { on: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null), svg = useRef<SVGSVGElement>(null);
  const press = useRef<{ at: Pt; t: number } | null>(null);

  // where the photo was last pressed, so the drop lands under the click that turned the effect on
  useEffect(() => {
    const btn = anchor.current?.closest<HTMLElement>(".pt-photo");
    if (!btn) return;
    const down = (e: PointerEvent) => {
      const r = btn.getBoundingClientRect();
      if (r.width) press.current = { at: { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }, t: performance.now() };
    };
    btn.addEventListener("pointerdown", down);
    return () => btn.removeEventListener("pointerdown", down);
  }, []);

  useEffect(() => {
    const el = svg.current, btn = anchor.current?.closest<HTMLElement>(".pt-photo");
    if (!on || !el || !btn) return;
    const cs = Array.from(el.querySelectorAll<SVGCircleElement>(".wr-pfx-bead circle"));
    /** Writes the blob's circles into both sets. */
    const draw = (b: Blob) => {
      const c = circles(b);
      cs.forEach((n, i) => {
        const [x, y, r] = c[i % SLOTS];
        n.setAttribute("cx", x.toFixed(2)); n.setAttribute("cy", y.toFixed(2)); n.setAttribute("r", r.toFixed(2));
      });
    };
    if (calm()) { draw(stillBlob()); return; }

    const p = press.current, landed = p && performance.now() - p.t < FRESH ? p.at : REST;
    const b = blobAt(landed.x, landed.y);
    const fig = btn.closest<HTMLElement>(".pt");
    let target: Pt | null = p && landed !== REST ? { ...landed } : null, raf = 0, last = 0;

    /** One step of the liquid; stops when it has settled, the tab is hidden or the portrait is off screen. */
    const tick = (now: number) => {
      raf = 0;
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      const moving = stepBlob(b, target, dt);
      draw(b);
      if (moving && !document.hidden && !fig?.hasAttribute("data-paused")) raf = requestAnimationFrame(tick); else last = 0;
    };
    const kick = () => { if (!raf && !calm()) raf = requestAnimationFrame(tick); };
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      target = { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
      kick();
    };
    const leave = () => { target = null; kick(); }; // it drifts home over the face
    btn.addEventListener("pointermove", move, { passive: true });
    btn.addEventListener("pointerleave", leave);
    draw(b);
    kick();
    return () => {
      cancelAnimationFrame(raf);
      btn.removeEventListener("pointermove", move);
      btn.removeEventListener("pointerleave", leave);
    };
  }, [on]);

  return (
    <>
      <span ref={anchor} className="wr-pfx-anchor" hidden />
      {/* the cast is PhotoFx's own filtered copy of the photo, so it is filtered once and never again while the
          liquid (its own composited layer, fx.css) moves over it */}
      <PhotoFx on={on} look="whiterelief" label="plaster cast · glaze" filter={CAST}>
        <svg ref={svg} className="wr-pfx" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" focusable="false">
          <defs>
            {/* the glaze: the photo's own colour, richer, mixed with a cobalt to terracotta to cream gradient map */}
            <filter id="wr-pfx-glaze" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feColorMatrix in="SourceGraphic" type="saturate" values="1.45" result="sat" />
              <feColorMatrix in="SourceGraphic" type="matrix" values={GREY} result="g" />
              <feComponentTransfer in="g" result="map">
                <feFuncR type="table" tableValues=".114 .784 1" /><feFuncG type="table" tableValues=".204 .412 .949" /><feFuncB type="table" tableValues=".471 .243 .839" />
              </feComponentTransfer>
              <feComposite in="sat" in2="map" operator="arithmetic" k1="0" k2=".5" k3=".56" k4="-.03" />
            </filter>
            {/* metaballs: blur the circles together, then cut the soft field at one level for a crisp liquid edge */}
            <filter id="wr-pfx-goo" filterUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120" colorInterpolationFilters="sRGB">
              <feGaussianBlur in="SourceGraphic" stdDeviation="2.6" result="b" />
              <feColorMatrix in="b" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 20 -9" />
            </filter>
            {/* the liquid's surface: the same edge, then a gloss on its lit shoulder, a dark rim and a contact shadow */}
            <filter id="wr-pfx-gloss" filterUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120" colorInterpolationFilters="sRGB">
              <feGaussianBlur in="SourceAlpha" stdDeviation="2.6" result="b" />
              <feColorMatrix in="b" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 20 -9" result="shape" />
              <feGaussianBlur in="shape" stdDeviation="2" result="sb" />
              <feSpecularLighting in="sb" surfaceScale="4" specularConstant="1" specularExponent="26" lightingColor="#FFFFFF" result="spec">
                <feDistantLight azimuth="-60" elevation="42" />
              </feSpecularLighting>
              <feComposite in="spec" in2="shape" operator="in" result="gloss" />
              <feMorphology in="shape" operator="erode" radius=".7" result="er" />
              <feComposite in="shape" in2="er" operator="out" result="rim" />
              <feFlood floodColor="#1B2F6E" floodOpacity=".5" />
              <feComposite in2="rim" operator="in" result="rimc" />
              <feOffset in="shape" dx="-1.1" dy="1.6" />
              <feGaussianBlur stdDeviation="1.6" />
              <feComposite in2="shape" operator="out" result="cast" />
              <feFlood floodColor="#3A2E22" floodOpacity=".32" />
              <feComposite in2="cast" operator="in" result="shadow" />
              <feMerge><feMergeNode in="shadow" /><feMergeNode in="rimc" /><feMergeNode in="gloss" /></feMerge>
            </filter>
            <mask id="wr-pfx-m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
              <Beads className="wr-pfx-mask" filter="url(#wr-pfx-goo)" />
            </mask>
          </defs>
          <image href={PHOTO_SRC} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid slice" filter="url(#wr-pfx-glaze)" mask="url(#wr-pfx-m)" />
          <Beads className="wr-pfx-gl" filter="url(#wr-pfx-gloss)" />
        </svg>
      </PhotoFx>
    </>
  );
}

"use client";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useSite } from "../SiteProvider";
import { Icon, Logo } from "../Glyph";
import { rest, step, type Body, type Box, type Hole } from "./cloud";
import "./cloud.css";

const ITEMS = [{ k: "github", label: "GitHub" }, { k: "linkedin", label: "LinkedIn" }, { k: "email", label: "Email" }, { k: "resume", label: "Resume" }] as const;
const LINKS: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]]; // the filament: a loop plus one cross-strand
const RING: [number, number][] = LINKS.slice(0, 4); // around a photo: the loop only, a cross-strand would cut the face
const REF: Box = { w: 1000, h: 320, size: 80 }; // server render: homes as percentages of a typical box, so no-JS shows a cloud too
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
const pc = (v: number, of: number) => `${((v / of) * 100).toFixed(2)}%`;

type Props = {
  /** The element the buttons orbit (the hero photo), rendered in the middle of the box; mark it `data-cl-hub`.
   *  The cloud measures it, keeps every button off it and draws a faint spoke from its rim to each button. */
  hub?: ReactNode;
  /** The reference box (and, with a hub, its hole) the server render places the buttons in. */
  layout?: Box;
  /** Extra classes on the box (`cl-orbit` for the hero) and per button (the hero's `pt-node pt-<key>` hooks). */
  className?: string;
  nodeClass?: (k: string) => string;
};

/** GitHub, LinkedIn, Email and Resume as four big buttons floating in a loose cluster: they orbit one another on a
 *  soft spring, never overlap, and lean toward the pointer; a faint filament joins them. Given a `hub` (the hero
 *  portrait) they circle it instead, never covering it, with spokes from its rim. One rAF, only while the cloud is on
 *  screen; `html.lite` / reduced motion draw the neat still arrangement. Restyle with the --pt-node-* tokens
 *  (`--cl-size` sets the button size). The buttons stay real links and buttons in a fixed tab order. */
export default function ContactCloud({ hub, layout = REF, className = "", nodeClass }: Props) {
  const { content } = useSite();
  const box = useRef<HTMLDivElement>(null);
  const orbit = !!hub;
  const links = orbit ? RING : LINKS;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>(".cl-node"));
    const lines = Array.from(el.querySelectorAll<SVGLineElement>(".cl-fil .cl-link"));
    const spokes = Array.from(el.querySelectorAll<SVGLineElement>(".cl-fil .cl-spoke"));
    const centre = el.querySelector<HTMLElement>("[data-cl-hub]");
    let b: Box = { ...layout }, bs: Body[] = rest(b);
    let raf = 0, last = 0, t = 0, visible = false;
    let pointer: [number, number] | null = null;

    // offsets, not getBoundingClientRect: the box is positioned, so it is the hub's offset parent, and the hub's
    // entrance `scale` must not shrink the hole
    const holeOf = (c: HTMLElement): Hole => ({ x: c.offsetLeft + c.offsetWidth / 2, y: c.offsetTop + c.offsetHeight / 2, r: c.offsetWidth / 2 });
    const measure = () => { b = { w: el.clientWidth, h: el.clientHeight, size: nodes[0].offsetWidth, hole: centre ? holeOf(centre) : undefined }; };
    const line = (l: SVGLineElement, x1: number, y1: number, x2: number, y2: number) => {
      l.setAttribute("x1", x1.toFixed(1)); l.setAttribute("y1", y1.toFixed(1)); l.setAttribute("x2", x2.toFixed(1)); l.setAttribute("y2", y2.toFixed(1));
    };
    const draw = () => {
      const half = b.size / 2, h = b.hole;
      // `translate`, not transform: the hover `scale` then grows a button about its own centre
      bs.forEach((p, i) => { nodes[i].style.translate = `${(p.x - half).toFixed(1)}px ${(p.y - half).toFixed(1)}px`; });
      links.forEach(([a, c], i) => line(lines[i], bs[a].x, bs[a].y, bs[c].x, bs[c].y));
      if (h) spokes.forEach((s, i) => {
        // from just off the photo's rim to the button's edge, along the line between their centres
        const p = bs[i], d = Math.hypot(p.x - h.x, p.y - h.y) || 1, ux = (p.x - h.x) / d, uy = (p.y - h.y) / d;
        line(s, h.x + ux * (h.r + 3), h.y + uy * (h.r + 3), p.x - ux * half, p.y - uy * half);
      });
    };
    const still = () => { measure(); bs = rest(b); draw(); };
    const tick = (now: number) => {
      raf = 0;
      if (calm()) { still(); return; }
      const dt = last ? Math.min(0.033, (now - last) / 1000) : 1 / 60;
      last = now; t += dt;
      step(bs, t, dt, b, pointer);
      draw();
      if (visible) raf = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(raf); raf = 0; last = 0;
      if (calm()) { still(); return; }
      if (!t) { t = 0.001; measure(); bs = rest(b); } // start from the neat arrangement
      if (visible) raf = requestAnimationFrame(tick);
    };

    // from here positions come from transforms: drop the server render's percentage anchors
    for (const n of nodes) { n.style.left = "0"; n.style.top = "0"; }
    still();
    const io = new IntersectionObserver(([en]) => { visible = !!en?.isIntersecting; sync(); });
    io.observe(el);
    const ro = new ResizeObserver(() => { measure(); if (calm() || !t) { bs = rest(b); draw(); } else for (const p of bs) { p.x = Math.min(b.w, p.x); p.y = Math.min(b.h, p.y); } });
    ro.observe(el);
    const mo = new MutationObserver(sync); // performance mode toggled
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      pointer = [e.clientX - r.left, e.clientY - r.top];
    };
    const onLeave = () => { pointer = null; };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); mo.disconnect(); el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerleave", onLeave); };
  }, [layout, links]);

  // the server render: every button, strand and spoke at its still place, in percentages of the reference box
  const still = rest(layout), h = layout.hole;
  const at = (i: number) => ({ x: pc(still[i].x, layout.w), y: pc(still[i].y, layout.h) });
  return (
    <div ref={box} className={`cl${className ? " " + className : ""}`} role="group" aria-label="Where to reach him">
      <svg className="cl-fil" aria-hidden="true">
        {links.map(([a, c]) => <line key={`${a}${c}`} className="cl-link" x1={at(a).x} y1={at(a).y} x2={at(c).x} y2={at(c).y} />)}
        {h && still.map((p, i) => {
          const d = Math.hypot(p.x - h.x, p.y - h.y) || 1, ux = (p.x - h.x) / d, uy = (p.y - h.y) / d, half = layout.size / 2;
          return <line key={i} className="cl-spoke" x1={pc(h.x + ux * (h.r + 3), layout.w)} y1={pc(h.y + uy * (h.r + 3), layout.h)} x2={pc(p.x - ux * half, layout.w)} y2={pc(p.y - uy * half, layout.h)} />;
        })}
      </svg>
      {hub}
      {ITEMS.map((n, i) => {
        // centred on its place by translate, which the effect then takes over in px
        const style = { left: at(i).x, top: at(i).y, translate: "-50% -50%", "--i": i } as CSSProperties;
        const inner = <>{n.k === "resume" ? <Icon name="file-text" /> : n.k === "email" ? <Icon name="mail" /> : <Logo slug={n.k} />}<span>{n.label}</span></>;
        const cls = `cl-node cl-${n.k}${nodeClass ? " " + nodeClass(n.k) : ""}`;
        if (n.k === "resume") return <button key={n.k} type="button" className={cls} style={style} data-resume="">{inner}</button>;
        if (n.k === "email") return <a key={n.k} className={cls} style={style} href={`mailto:${content.links.email}`} data-compose="Hello">{inner}</a>;
        return <a key={n.k} className={cls} style={style} href={content.links[n.k]} target="_blank" rel="noopener">{inner}</a>;
      })}
    </div>
  );
}

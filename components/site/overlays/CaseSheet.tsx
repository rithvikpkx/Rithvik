"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Icon, Logo } from "../Glyph";
import { useSite } from "../SiteProvider";
import ProjectArt from "../work/ProjectArt";
import Window from "../windows/Window";
import { place, windowEl } from "../windows/stack";
import { playInk, snapshot } from "../fx/ink/inkRipple";
import { register } from "../play/bus";
import "../case/case.css";
import "../fx/ink/ink.css";

const isHttp = (u: string) => /^https?:\/\//i.test(u);

/** How a source link presents: a video to watch, code on GitHub, or a site, with a clear label and its host. */
function sourceOf(key: string, url: string): { kind: "video" | "github" | "site"; label: string; host: string } {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  if (/youtube\.com|youtu\.be|vimeo\.com|loom\.com/.test(host) || /demo|video/i.test(key)) return { kind: "video", label: "Watch the demo", host };
  if (host === "github.com") return { kind: "github", label: /\/[^/]+\/[^/]+/.test(new URL(url).pathname) ? "View the code" : "GitHub profile", host };
  return { kind: "site", label: key.charAt(0).toUpperCase() + key.slice(1), host };
}

/** The project case window: a large floating window (movable, resizable, maximisable) with the project's story, links
 *  and a next-project button. Non-modal, so the page, the chat and other windows stay usable around it. */
export default function CaseSheet({ slug }: { slug: string }) {
  const { content, close: closeLayer, openCase, layers } = useSite();
  const bodyRef = useRef<HTMLElement>(null);
  const prev = useRef<{ l: string; t: string; w: string; h: string } | null>(null); // size and spot before maximising

  const i = content.projects.findIndex((p) => p.slug === slug);
  const p = content.projects[i];
  const n = content.projects.length;
  const next = content.projects[(i + 1) % n];
  const before = content.projects[(i - 1 + n) % n];
  const pending = useRef<{ old: HTMLElement; scroll: number; x: number; y: number } | null>(null); // a step waiting for the new project to render
  const stopInk = useRef<() => void>(() => {});

  // Next project swaps the content in place, so reset the scroll; a step from the arrows or Next plays the ink
  // ripple over the swap (before paint, so the new project never flashes in un-masked).
  useLayoutEffect(() => {
    const body = bodyRef.current, step = pending.current;
    pending.current = null;
    body?.scrollTo(0, 0);
    if (body && step) stopInk.current = playInk(body, step.old, step.scroll, step.x, step.y);
  }, [slug]);
  useEffect(() => { const s = stopInk; return () => s.current(); }, []); // closing mid-sweep leaves no layers behind

  /** Moves to the previous or next project, rippling it in from where the control was pressed (its centre when
   *  pressed from the keyboard). */
  const step = (dir: 1 | -1, e: React.MouseEvent<HTMLElement>) => {
    const body = bodyRef.current, to = dir > 0 ? next : before;
    if (!to || to.slug === slug) return;
    stopInk.current();
    if (body) {
      const b = body.getBoundingClientRect(), c = e.currentTarget.getBoundingClientRect();
      const kb = e.detail === 0; // a keyboard "click" has no pointer position
      const cx = kb ? c.left + c.width / 2 : e.clientX, cy = kb ? c.top + c.height / 2 : e.clientY;
      pending.current = { old: snapshot(body), scroll: body.scrollTop, x: Math.max(0, Math.min(b.width, cx - b.left)), y: Math.max(0, Math.min(b.height, cy - b.top)) };
    }
    openCase(to.slug);
    // reopening brings the window forward and focuses it; keep keyboard focus on the control that was pressed
    const btn = e.currentTarget;
    requestAnimationFrame(() => { if (btn.isConnected) btn.focus({ preventScroll: true }); });
  };

  /** Fills the screen, or goes back to where it was. */
  const toggleMax = () => {
    const w = windowEl("project");
    if (!w) return;
    if (prev.current) { const r = prev.current; Object.assign(w.style, { left: r.l, top: r.t, width: r.w, height: r.h }); prev.current = null; return; }
    prev.current = { l: w.style.left, t: w.style.top, w: w.style.width, h: w.style.height };
    place(w, "center", "full");
  };

  // The agent's controls for the open project (target "case") while this window is mounted.
  useEffect(() => {
    if (!p) return;
    const total = content.projects.length;
    return register("case", {
      next: () => { openCase(next.slug); return `Opened the next project: ${next.title}.`; },
      max: () => { if (prev.current) return `${p.title} already fills the screen.`; toggleMax(); return `Maximised ${p.title}.`; },
      restore: () => { if (!prev.current) return `${p.title} is already at its normal size.`; toggleMax(); return `Restored ${p.title} to its size.`; },
      top: () => { bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" }); return `Back at the top of ${p.title} (project ${i + 1} of ${total}).`; },
      close: () => { closeLayer("case"); return `Closed ${p.title}.`; },
    });
  });

  if (!p) return null;
  const order = { video: 0, github: 1, site: 2 } as const;
  const links = Object.entries(p.links).filter(([, u]) => isHttp(u)).sort(([a, u], [b, v]) => order[sourceOf(a, u).kind] - order[sourceOf(b, v).kind]);

  return (
    <Window title={p.title} icon={p.icon} label={`Project: ${p.title}`} name="project" className="case-win" onClose={() => closeLayer("case")} opened={layers.case}
      actions={<>
        {n > 1 && <>
          <button type="button" className="ui-ic case-step" onClick={(e) => step(-1, e)} aria-label={`Previous project: ${before.title}`} title={`Previous: ${before.title}`}><Icon name="arrow-left" /></button>
          <button type="button" className="ui-ic case-step" onClick={(e) => step(1, e)} aria-label={`Next project: ${next.title}`} title={`Next: ${next.title}`}><Icon name="arrow-right" /></button>
        </>}
        <button type="button" className="ui-ic" onClick={toggleMax} aria-label="Maximise or restore"><Icon name="maximize-2" /></button>
      </>}>
      <article className="sheet-body case-body" ref={bodyRef} tabIndex={-1} aria-labelledby="case-h">
        <div className="case case-card">
          <p className="case-kind"><Icon name={p.icon} /> <span data-edit={`project:${p.slug}:kind`}>{p.kind}</span><span className="case-ctx" data-edit={`project:${p.slug}:ctx`}>{p.ctx}</span></p>
          <h1 id="case-h" data-edit={`project:${p.slug}:headline`}>{p.headline}</h1>
          {/* the sources first and big: a demo to watch, the code to read */}
          {links.length > 0 && (
            <div className="case-src">
              {links.map(([k, u], j) => {
                const src = sourceOf(k, u);
                return (
                  <a key={k} className={`case-src-b${j === 0 ? " primary" : ""}`} href={u} target="_blank" rel="noopener noreferrer">
                    {src.kind === "github" ? <Logo slug="github" /> : <Icon name={src.kind === "video" ? "play" : "external-link"} />}
                    <span><b>{src.label}</b><small>{src.host}</small></span>
                  </a>
                );
              })}
            </div>
          )}
          <ul className="case-bullets">{p.desc.map((d, i) => <li key={d} data-edit={`project:${p.slug}:desc.${i}`}>{d}</li>)}</ul>
          <div className="chips">{p.tags.map((t) => <span className="chip" key={t}>{t}</span>)}</div>
          <figure className="case-art"><ProjectArt project={p} rank={content.projects.length > 1 ? i / (content.projects.length - 1) : 0} /></figure>
          <button type="button" className="case-next" onClick={(e) => step(1, e)}><span>Next</span><b>{next.title}</b></button>
        </div>
      </article>
    </Window>
  );
}

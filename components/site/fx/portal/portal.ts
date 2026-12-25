/* Portal: the hero's Recruiter mode link as a doorway. On a plain click an arch rises out of the link (the R and K of
 * the monogram standing in it) with recruiter mode already visible inside, small and tilted like a room seen
 * through a door; it squeezes, then grows until it swallows the screen while the page behind zooms toward it and the
 * room inside straightens and lands at full size. Then the real navigation happens, onto the same colours.
 * DOM only: one clip-path inset() and a few transforms per frame, and only during the ~1.5s trip. */
import { archAt, archInset, innerAt, partAt, restArch, zoomAt } from "@/lib/fx/portal";

const DUR = 1.45; // seconds for the whole trip

/** Recruiter mode's own two palettes (components/recruiter/recruiter.css), so the room inside the arch is the page
 *  you land on. Kept in step with that file by hand; only the colours the preview paints. */
const RT = {
  light: { bg: "#ffffff", soft: "#f6f7f9", fg: "#111318", muted: "#5b616e", line: "#e3e6eb", accent: "#2557d6" },
  dark: { bg: "#0e1014", soft: "#161920", fg: "#eceef2", muted: "#9aa1ad", line: "#262a33", accent: "#7ea6ff" },
};

/** The text the preview shows: only what recruiter mode itself shows at the top of the page. */
export type PortalInfo = { name: string; status: string; line: string };

/** True when the trip should be skipped: performance mode, reduced motion, or the look opted out (`--fx-portal: off`). */
export function portalCalm(): boolean {
  const root = document.documentElement;
  return root.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches
    || getComputedStyle(root).getPropertyValue("--fx-portal").trim() === "off";
}

/** Which palette recruiter mode will open in: the visitor's last pick there, else their system's (its boot script). */
function rtTheme(): keyof typeof RT {
  try { const t = localStorage.getItem("rithvik-rt"); if (t === "dark" || t === "light") return t; } catch { /* storage blocked */ }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Element factory: tag, class, optional text. */
function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Builds the room inside the arch: recruiter mode's header and hero at full viewport size, the rest as quiet rules. */
function room(info: PortalInfo): HTMLElement {
  const pg = mk("div", "ptl-pg");
  const top = mk("div", "ptl-top");
  top.append(mk("b", "", info.name), mk("span", "ptl-tag", "Recruiter view"));
  const main = mk("div", "ptl-main");
  const hero = mk("div", "ptl-hero");
  const ph = mk("div", "ptl-ph");
  const img = mk("img");
  img.src = "/images/rithvik.jpeg"; img.alt = ""; img.decoding = "async";
  ph.append(img);
  const copy = mk("div");
  const btns = mk("span", "ptl-btns");
  for (let i = 0; i < 4; i++) btns.append(mk("i", i === 3 ? "pri" : ""));
  copy.append(mk("p", "ptl-name", info.name), mk("p", "ptl-role", info.status), mk("p", "ptl-line", info.line), btns);
  hero.append(ph, copy);
  main.append(hero);
  for (const head of ["About", "Experience", "Projects"]) { // section heads as recruiter mode prints them, bodies as rules
    main.append(mk("p", "ptl-h2", head));
    const rules = mk("div", "ptl-rules");
    for (let i = 0; i < 3; i++) rules.append(mk("i"));
    main.append(rules);
  }
  pg.append(top, main);
  return pg;
}

/** Plays the trip from `link`, then navigates to `href`. Returns false (and does nothing) when it should not run. */
export function openPortal(link: HTMLElement, href: string, info: PortalInfo): boolean {
  if (portalCalm()) return false;
  if (document.querySelector(".ptl")) return true; // a second click mid-trip: already on the way
  const W = innerWidth, H = innerHeight, th = RT[rtTheme()];
  const lr = link.getBoundingClientRect(), icon = link.querySelector("svg")?.getBoundingClientRect() ?? lr;
  const m = restArch(Math.min(W - 70, Math.max(70, icon.left + icon.width / 2)), Math.max(150, lr.top - 8), H);

  const root = mk("div", "ptl");
  root.setAttribute("aria-hidden", "true");
  root.style.setProperty("--ptl-bg", th.bg); root.style.setProperty("--ptl-soft", th.soft); root.style.setProperty("--ptl-fg", th.fg);
  root.style.setProperty("--ptl-muted", th.muted); root.style.setProperty("--ptl-line", th.line); root.style.setProperty("--ptl-accent", th.accent);
  const veil = mk("div", "ptl-veil");
  const far = mk("div", "ptl-far");
  const pg = room(info);
  far.append(pg);
  const rim = mk("div", "ptl-rim");
  const shade = mk("div", "ptl-shade");
  const lt = mk("div", "ptl-lt"), lR = mk("span", "", "R"), lK = mk("span", "", "K");
  lt.append(lR, lK);
  rim.append(shade, lt);
  root.append(veil, far, rim);
  document.body.append(root);

  // the page behind: zoomed about the arch's foot (main only, so the fixed layers keep their place)
  const stage = document.getElementById("stage");
  const sr = stage?.getBoundingClientRect();
  if (stage && sr) {
    stage.style.transformOrigin = `${(m.x + m.w / 2 - sr.left).toFixed(1)}px ${(m.y + m.h - sr.top).toFixed(1)}px`;
    stage.style.willChange = "transform";
  }

  let raf = 0, p = 0, last = 0, gone = false;
  /** Leaves for the real page (once). */
  const go = () => { if (gone) return; gone = true; cancelAnimationFrame(raf); location.assign(href); };
  /** Puts the page back as it was: used when the browser restores this page from its back/forward cache. */
  const reset = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    cancelAnimationFrame(raf); clearTimeout(safety);
    root.remove();
    if (stage) { stage.style.removeProperty("transform"); stage.style.removeProperty("transform-origin"); stage.style.removeProperty("will-change"); }
    removeEventListener("pageshow", reset);
  };
  addEventListener("pageshow", reset);
  const safety = window.setTimeout(go, DUR * 1000 + 700); // a stalled frame loop (hidden tab) must never strand the visitor

  /** Writes the whole state for progress p: the arch's clip, the room's transform, the rim, the letters, the zoom. */
  const apply = () => {
    const a = archAt(p, m, W, H), clip = archInset(a, W, H);
    far.style.clipPath = clip;
    far.style.setProperty("-webkit-clip-path", clip);
    const r = innerAt(p, a, m, W, H);
    pg.style.transform = `translate(${r.tx.toFixed(2)}px,${r.ty.toFixed(2)}px) perspective(${(W * 1.5).toFixed(0)}px) rotateY(${r.ry.toFixed(2)}deg) rotateX(${r.rx.toFixed(2)}deg) scale(${r.s.toFixed(4)})`;
    const grow = Math.min(1, Math.max(0, (a.w - m.w) / Math.max(1, W - m.w)));
    const bw = Math.max(2, W * 0.0028) * (1 + grow * 1.5);
    rim.style.transform = `translate(${(a.x - bw).toFixed(2)}px,${(a.y - bw).toFixed(2)}px)`;
    rim.style.width = `${(a.w + 2 * bw).toFixed(2)}px`; rim.style.height = `${(a.h + 2 * bw).toFixed(2)}px`;
    rim.style.borderWidth = `${bw.toFixed(2)}px`;
    rim.style.borderRadius = `${(a.rt + bw).toFixed(2)}px ${(a.rt + bw).toFixed(2)}px ${(a.rb + bw).toFixed(2)}px ${(a.rb + bw).toFixed(2)}px`;
    rim.style.opacity = a.w < 2 ? "0" : "1";
    const part = partAt(p);
    lt.style.fontSize = `${(m.w * 0.62).toFixed(1)}px`;
    lt.style.opacity = (Math.min(1, a.w / m.w) * (1 - part * part)).toFixed(3);
    shade.style.opacity = (1 - part).toFixed(3);
    lR.style.transform = `translate(${(-part * a.w * 0.56).toFixed(1)}px,0) scale(${(1 + part * 0.7).toFixed(3)})`;
    lK.style.transform = `translate(${(part * a.w * 0.56).toFixed(1)}px,0) scale(${(1 + part * 0.7).toFixed(3)})`;
    veil.style.opacity = (Math.max(0, Math.min(1, p * 1.6 - 0.45)) * 0.55).toFixed(3);
    if (stage) stage.style.transform = `scale(${zoomAt(p).toFixed(4)})`;
  };
  /** One frame of the trip; navigates once the room fills the screen. */
  const frame = (now: number) => {
    if (document.hidden) { go(); return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now; p = Math.min(1, p + dt / DUR);
    apply();
    if (p >= 1) { go(); return; }
    raf = requestAnimationFrame(frame);
  };
  apply();
  raf = requestAnimationFrame(frame);
  return true;
}

/** Warms the browser's cache for the destination once (same origin, so no new CSP host). */
export function prefetch(href: string) {
  if (document.head.querySelector(`link[rel="prefetch"][href="${href}"]`)) return;
  const l = mk("link");
  l.rel = "prefetch"; l.href = href;
  document.head.append(l);
}

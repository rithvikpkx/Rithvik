"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Content } from "@/lib/content/types";
import type { CodeWalk } from "@/lib/agent/code";
import Overlays from "./overlays/Overlays";

/** Where a composer draft came from. `agentSessionId` links the email to the RAG conversation (owner-only context). */
export type ComposerMeta = { agentSessionId?: string };

export type Overlay =
  | { kind: "case"; slug: string }
  | { kind: "composer"; subject: string; body?: string; meta?: ComposerMeta }
  | { kind: "resume"; window?: boolean }
  /** `originRect` = fly the question from there into the dock's input, then send it (see AgentDock); without it the question only prefills the prompt.
   *  `auto` = the page opened it, not the visitor, so tracking skips it. */
  | { kind: "agent"; question?: string; originRect?: DOMRect; auto?: boolean }
  | { kind: "play"; id?: string }
  /** The code window, on one file of a code walk (voice mode's show_code). */
  | { kind: "code"; walk: CodeWalk }
  | null;

/** A layer over the page: the case sheet, the floating windows and the agent. Several can be open at once. */
export type LayerKind = NonNullable<Overlay>["kind"];
export type Layers = { [K in LayerKind]?: Extract<NonNullable<Overlay>, { kind: K }> };

/** How the agent is opened: `originRect` flies the question in (see AgentDock); `auto` marks a page-driven open, not a visitor's. */
export type OpenAgentOpts = { originRect?: DOMRect; auto?: boolean };

export type Toast = { id: number; message: string; undo?: () => void; label?: string }; // label defaults to "Undo"

type SiteCtx = {
  content: Content;
  /** The layer opened most recently (tracking and design effects react to openings). */
  overlay: Overlay;
  /** Every open layer, by kind. */
  layers: Layers;
  openCase: (slug: string) => void;
  openComposer: (subject?: string, body?: string, meta?: ComposerMeta) => void; // body prefills the draft; it never sends
  /** `window`: the floating window even where the page shows the resume inline (/recruiter), e.g. for a resume walk. */
  openResume: (o?: { window?: boolean }) => void;
  /** Opens the agent. With `opts.originRect` the question flies from that rect into the prompt and is sent; plain `openAgent(q)` prefills it.
   *  `openAgent({ auto: true })` (or `openAgent(undefined, { auto: true })`) is a page-driven open that tracking ignores.
   *  With no question it does nothing while the agent is already open. */
  openAgent: (question?: string | OpenAgentOpts, opts?: OpenAgentOpts) => void;
  openPlay: (id?: string) => void;
  openCode: (walk: CodeWalk) => void;
  /** Closes one layer; with no kind, the one opened most recently. */
  close: (kind?: LayerKind) => void;
  toasts: Toast[];
  toast: (message: string, undo?: () => void, label?: string) => void;
  dismissToast: (id: number) => void;
  lite: boolean; // performance mode (`html.lite`)
  setLite: (on: boolean) => void;
};

const Ctx = createContext<SiteCtx | null>(null);

/** Shared state for the v7 site: content, the open layers, toasts, performance mode. */
export function useSite(): SiteCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSite outside SiteProvider");
  return c;
}

let toastSeq = 0;
export const LITE_KEY = "rithvik-lite";

/** Notifies useSyncExternalStore when <html>'s class list changes. */
function subscribeLite(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}

/** Provides useSite() and wires the mockup's declarative hooks (data-case, data-compose,
 *  data-resume, data-agent, data-play, data-copy) so designs stay plain markup. `overlays` defaults to the
 *  stock layer stack; SitePage passes null and mounts <Overlays /> itself inside DesignProvider, so the agent
 *  and composer can read the active design (rendered here they sit outside that context). */
export default function SiteProvider({ content, children, overlays = <Overlays /> }: { content: Content; children: React.ReactNode; overlays?: React.ReactNode }) {
  const [overlay, setLast] = useState<Overlay>(null);
  const [layers, setLayers] = useState<Layers>({});
  /** Opens (or refreshes) one layer, leaving the others open. */
  const setOverlay = useCallback((o: NonNullable<Overlay>) => {
    setLast(o); setLayers((l) => ({ ...l, [o.kind]: o }));
    // voice mode's co-pilot (components/site/agent/copilot) notices a case sheet or the resume opening
    window.dispatchEvent(new CustomEvent("rv:overlay", { detail: { kind: o.kind, slug: o.kind === "case" ? o.slug : undefined } }));
  }, []);
  const close = useCallback((kind?: LayerKind) => {
    setLayers((l) => {
      const k = kind ?? overlay?.kind;
      if (!k || !l[k]) return l;
      const n = { ...l };
      delete n[k];
      return n;
    });
    setLast((o) => (!kind || o?.kind === kind ? null : o));
  }, [overlay]);
  // read by openAgent so a repeat open (voice mode calls it per transcript delta) bails without a state change
  const layersRef = useRef(layers);
  useEffect(() => { layersRef.current = layers; });
  /** Opens the agent layer; skipped when it is already open and there is no new question, so nothing re-renders or re-tracks. */
  const openAgent = useCallback((question?: string | OpenAgentOpts, opts?: OpenAgentOpts) => {
    const o = typeof question === "object" ? question : opts; // openAgent({ auto: true }) is the short form
    const q = typeof question === "string" ? question : undefined;
    if (!q && layersRef.current.agent) return;
    setOverlay({ kind: "agent", question: q, originRect: o?.originRect, ...(o?.auto ? { auto: true } : {}) });
  }, [setOverlay]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // `html.lite` is the single source of truth (set pre-paint by the design engine), so
  // state can't drift from the class and SSR (false) hydrates without a mismatch.
  const lite = useSyncExternalStore(subscribeLite, () => document.documentElement.classList.contains("lite"), () => false);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((message: string, undo?: () => void, label?: string) => {
    const id = ++toastSeq;
    setToasts((t) => [...t.slice(-2), { id, message, undo, label }]);
    setTimeout(() => dismissToast(id), 4000);
  }, [dismissToast]);

  const setLite = useCallback((on: boolean) => {
    document.documentElement.classList.toggle("lite", on);
    try { localStorage.setItem(LITE_KEY, on ? "1" : "0"); } catch {}
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>(
        "[data-case],[data-compose],[data-resume],[data-agent],[data-play],[data-copy]",
      );
      if (!el) return;
      // a modified click on a real link (Cmd/Ctrl/Shift/Alt) is the visitor asking for a new tab: let the browser have it
      if (el.tagName === "A" && (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
      const d = el.dataset;
      e.preventDefault();
      if (d.case !== undefined) setOverlay({ kind: "case", slug: d.case });
      else if (d.compose !== undefined) setOverlay({ kind: "composer", subject: d.compose });
      else if (d.resume !== undefined) setOverlay({ kind: "resume" });
      else if (d.agent !== undefined) setOverlay({ kind: "agent", question: d.agent || undefined });
      else if (d.play !== undefined) setOverlay({ kind: "play", id: d.play || undefined });
      else if (d.copy !== undefined) navigator.clipboard?.writeText(d.copy).then(() => toast("Copied"), () => {});
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [toast, setOverlay]);

  const value = useMemo<SiteCtx>(() => ({
    content, overlay, layers, toasts, toast, dismissToast, lite, setLite, close,
    openCase: (slug) => setOverlay({ kind: "case", slug }),
    openComposer: (subject = "", body?: string, meta?: ComposerMeta) => setOverlay({ kind: "composer", subject, body, meta }),
    openResume: (o) => setOverlay({ kind: "resume", window: o?.window }),
    openAgent,
    openPlay: (id) => setOverlay({ kind: "play", id }),
    openCode: (walk) => setOverlay({ kind: "code", walk }),
  }), [content, overlay, layers, toasts, toast, dismissToast, lite, setLite, close, setOverlay, openAgent]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {overlays}
    </Ctx.Provider>
  );
}

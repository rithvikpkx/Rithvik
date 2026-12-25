"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, Excalidraw, MainMenu, exportToBlob, exportToClipboard, exportToSvg, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import { DesignContext } from "../DesignProvider";
import { useSite } from "../SiteProvider";
import { Icon as Ic } from "../Glyph";
import { register, registerSketcher, type SketchHooks } from "./bus";
import { buildSketch, isRag, type BuiltSketch } from "./sketch";

const KEY = "rithvik-artboard";

// Excalidraw builds its font faces on first render, from fonts the postinstall script copies to public/excalidraw/fonts.
// It also appends an esm.sh fallback to every source, and Chrome reports a CSP violation for each blocked one even when
// the self-hosted copy loads, so the fallback is dropped rather than allow-listed.
if (typeof window !== "undefined" && !("EXCALIDRAW_ASSET_PATH" in window)) {
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: "/excalidraw/" });
  const Native = window.FontFace;
  window.FontFace = class extends Native {
    constructor(family: string, src: string | BufferSource, d?: FontFaceDescriptors) {
      super(family, typeof src === "string" ? src.split(/,\s*(?=url\()/).filter((s) => !s.includes("//esm.sh/")).join(", ") : src, d);
    }
  };
}

/** The saved scene, or null when there is none (or storage is blocked). Excalidraw restores/validates it on load. */
function loadScene(): ExcalidrawInitialDataState | null {
  try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}

/** Light or dark outside the design engine: /recruiter's `data-rt`, else the system preference. */
function pageDark(): boolean {
  if (typeof document === "undefined") return false;
  const rt = document.documentElement.dataset.rt;
  return rt ? rt === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Hands a blob to the browser as a download through a temporary object URL. */
function download(blob: Blob, name: string) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Takes RAG's sketches off the board as one undo step, leaving every element of the visitor's own, and ends the current
 *  sketch's narration. Returns how many elements went. */
function dropSketch(api: ExcalidrawImperativeAPI, current: React.RefObject<{ hooks?: SketchHooks } | null>): number {
  current.current?.hooks?.onGone?.();
  current.current = null;
  const scene = api.getSceneElementsIncludingDeleted(), keep = scene.filter((e) => !isRag(e));
  if (keep.length !== scene.length) api.updateScene({ elements: keep, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  return scene.length - keep.length;
}

/** The Artboard toy: the Excalidraw editor, themed to the active look, saved locally, with an Export menu and a New action. */
export default function Artboard({ hidden = false }: { hidden?: boolean }) {
  // Null-safe: /recruiter and the lab harnesses have no DesignProvider, so the page's own light/dark decides there.
  const design = useContext(DesignContext);
  const { toast } = useSite();
  const look = design?.entries.find((e) => e.id === design.current);
  const dark = look ? !!(look.kind === "design" ? look.meta.dark : look.dark) : pageDark();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [initial] = useState(loadScene);
  const [panel, setPanel] = useState<"export" | "new" | null>(null);
  const [opt, setOpt] = useState({ scale: 2, bg: true, dark, embed: false });
  const save = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  // RAG's current whiteboard sketch: what it is, how many boxes show, and who narrates it
  const sketch = useRef<{ built: BuiltSketch; shown: number; hooks?: SketchHooks } | null>(null);
  const [hasSketch, setHasSketch] = useState(false);

  // Flushes a pending save when the window closes, and when the tab is hidden or unloaded.
  useEffect(() => {
    const flush = () => { clearTimeout(timer.current); save.current?.(); save.current = null; };
    addEventListener("pagehide", flush);
    return () => { removeEventListener("pagehide", flush); flush(); };
  }, []);

  /** Debounces a localStorage write of the scene; a quota error (big images) retries without the image files. */
  const onChange: React.ComponentProps<typeof Excalidraw>["onChange"] = (elements, appState, files) => {
    const has = elements.some((e) => !e.isDeleted && isRag(e));
    if (has !== hasSketch) setHasSketch(has);
    // the visitor cleared the board (New) or deleted the sketch by hand: its narration stops
    if (!has && sketch.current?.shown) { sketch.current.hooks?.onGone?.(); sketch.current = null; }
    save.current = () => {
      try { localStorage.setItem(KEY, serializeAsJSON(elements, appState, files, "local")); }
      catch { try { localStorage.setItem(KEY, serializeAsJSON(elements, appState, {}, "local")); } catch {} }
    };
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { save.current?.(); save.current = null; }, 600);
  };

  // The agent's one control: clear, which the chat always offers as a button the visitor clicks (never automatic).
  useEffect(() => {
    if (!api) return;
    return register("artboard", { clear: () => { api.resetScene(); try { localStorage.removeItem(KEY); } catch {} return "Cleared the artboard: a blank board."; } });
  }, [api]);

  // RAG's whiteboard (the Whiteboard architect): sketches drawn beside the visitor's drawing, revealed box by box
  useEffect(() => {
    if (!api) return;
    /** Shows the first `n` boxes of the current sketch. The visitor's elements stay as they are, and so does any change
     *  they made to a box already shown; older sketches go. The last step is one undo entry for the whole sketch. */
    const show = (n: number) => {
      const cur = sketch.current;
      if (!cur) return;
      const { built } = cur, next = Math.min(n, built.steps);
      if (next <= cur.shown) return; // nothing new to show (the narration's closing reveal after its last box)
      cur.shown = next;
      const visible = built.elements.filter((e) => built.stepOf(e) < cur.shown);
      const ids = new Set(visible.map((e) => e.id)), all = new Set(built.elements.map((e) => e.id));
      const scene = api.getSceneElementsIncludingDeleted();
      const live = new Map(scene.filter((e) => e.customData?.rag === built.id).map((e) => [e.id, e]));
      const mine = visible.map((e): ExcalidrawElement => {
        const was = live.get(e.id);
        // bindings only to what shows (an arrow still hidden can't be bound yet), plus any the visitor added
        const bound = [...(e.boundElements ?? []).filter((b) => ids.has(b.id)), ...(was?.boundElements ?? []).filter((b) => !all.has(b.id))];
        return { ...(was ?? e), boundElements: bound.length ? bound : null };
      });
      const done = cur.shown >= built.steps;
      api.updateScene({ elements: [...scene.filter((e) => !isRag(e)), ...mine], captureUpdate: done ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.EVENTUALLY });
    };
    const off = registerSketcher({
      draw: (d, hooks) => {
        sketch.current?.hooks?.onGone?.(); // a new sketch replaces the last: its narration ends
        const built = buildSketch(d, api.getSceneElements());
        sketch.current = { built, shown: 0, hooks };
        const calm = document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches;
        api.scrollToContent(built.elements, { fitToViewport: true, viewportZoomFactor: 0.85, animate: !calm });
        return { reveal: (n) => { if (sketch.current?.built === built) show(n); } };
      },
      clearSketch: () => dropSketch(api, sketch),
    });
    // the Play window closed mid-sketch: its narration ends rather than describing boxes nobody can see
    return () => { off(); sketch.current?.hooks?.onGone?.(); sketch.current = null; };
  }, [api]);

  /** The Remove button and menu item: only RAG's sketch goes. */
  const removeSketch = () => { if (api) dropSketch(api, sketch); };

  /** Runs one export with the panel's options; reports an empty board or a failure as a toast. */
  const run = async (kind: "png" | "svg" | "copy" | "json") => {
    if (!api) return;
    const elements = api.getSceneElements(), files = api.getFiles();
    if (!elements.length) return toast("Draw something first");
    const appState = { ...api.getAppState(), exportBackground: opt.bg, exportWithDarkMode: opt.dark, exportEmbedScene: opt.embed };
    const dims = (w: number, h: number) => ({ width: w * opt.scale, height: h * opt.scale, scale: opt.scale });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    try {
      if (kind === "png") download(await exportToBlob({ elements, appState, files, mimeType: "image/png", getDimensions: dims }), `artboard-${stamp}.png`);
      else if (kind === "svg") download(new Blob([(await exportToSvg({ elements, appState, files })).outerHTML], { type: "image/svg+xml" }), `artboard-${stamp}.svg`);
      else if (kind === "json") download(new Blob([serializeAsJSON(elements, appState, files, "local")], { type: "application/json" }), `artboard-${stamp}.excalidraw`);
      else { await exportToClipboard({ elements, appState, files, type: "png", getDimensions: dims }); toast("PNG copied"); }
      setPanel(null);
    } catch { toast(kind === "copy" ? "Clipboard blocked by the browser" : "Export failed"); }
  };

  const toggle = (k: "bg" | "dark" | "embed", label: string) => (
    <label className="art-check"><input type="checkbox" checked={opt[k]} onChange={(e) => setOpt({ ...opt, [k]: e.target.checked })} />{label}</label>
  );


  /** Toggles a panel; the export panel starts from the look's light/dark. */
  const show = (p: "export" | "new") => { if (p === "export") setOpt({ ...opt, dark }); setPanel(panel === p ? null : p); };
  const esc = (e: React.KeyboardEvent) => { if (e.key === "Escape" && panel) { e.preventDefault(); setPanel(null); } }; // consumed: the agent stays open

  return (
    <div
      className="play-pane artboard" data-pane="artboard" hidden={hidden}
      // The window is draggable, so Excalidraw's cached canvas offset goes stale; re-measure before the pointer lands.
      onPointerEnter={() => api?.refresh()}
      onPointerDownCapture={(e) => { if (panel && !(e.target as Element).closest(".art-pop, .art-top")) setPanel(null); }}
    >
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={initial}
        onChange={onChange}
        theme={dark ? "dark" : "light"}
        UIOptions={{ canvasActions: { toggleTheme: false } }}
        // Phones reach these through the menu: in Excalidraw's mobile toolbar they push the tools off-screen.
        renderTopRightUI={(isMobile) => isMobile ? null : (
          <div className="art-top">
            {hasSketch && <button type="button" className="art-btn" onClick={removeSketch}>Remove RAG&apos;s sketch</button>}
            <button type="button" className="art-btn" aria-expanded={panel === "new"} onClick={() => show("new")}><Ic name="plus" />New</button>
            <button type="button" className="art-btn art-primary" aria-expanded={panel === "export"} onClick={() => show("export")}><Ic name="download" />Export</button>
          </div>
        )}
      >
        <MainMenu>
          <MainMenu.Item icon={<Ic name="download" />} onSelect={() => show("export")}>Export…</MainMenu.Item>
          <MainMenu.Item icon={<Ic name="plus" />} onSelect={() => show("new")}>New drawing</MainMenu.Item>
          {hasSketch && <MainMenu.Item onSelect={removeSketch}>Remove RAG&apos;s sketch</MainMenu.Item>}
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
      {panel === "new" && (
        <div className="art-pop" role="dialog" aria-label="New drawing" onKeyDown={esc}>
          <p>Clear the board? This can&apos;t be undone.</p>
          <div className="art-row">
            <button type="button" className="art-btn art-primary" onClick={() => { api?.resetScene(); try { localStorage.removeItem(KEY); } catch {} setPanel(null); }}>Clear</button>
            <button type="button" className="art-btn" onClick={() => setPanel(null)}>Cancel</button>
          </div>
        </div>
      )}
      {panel === "export" && (
        <div className="art-pop" role="dialog" aria-label="Export" onKeyDown={esc}>
          <div className="art-row" role="radiogroup" aria-label="PNG scale">
            <span className="art-k">Scale</span>
            {[1, 2, 3].map((s) => <button key={s} type="button" role="radio" aria-checked={opt.scale === s} className="art-seg" onClick={() => setOpt({ ...opt, scale: s })}>{s}×</button>)}
          </div>
          {toggle("bg", "Background")}
          {toggle("dark", "Dark mode")}
          {toggle("embed", "Embed scene in SVG")}
          <div className="art-grid">
            <button type="button" className="art-btn art-primary" onClick={() => run("png")}>PNG</button>
            <button type="button" className="art-btn art-primary" onClick={() => run("svg")}>SVG</button>
            <button type="button" className="art-btn" onClick={() => run("copy")}><Ic name="copy" />Copy PNG</button>
            <button type="button" className="art-btn" onClick={() => run("json")}>.excalidraw</button>
          </div>
        </div>
      )}
    </div>
  );
}

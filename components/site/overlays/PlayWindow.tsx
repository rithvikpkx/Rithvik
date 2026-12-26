"use client";
import dynamic from "next/dynamic";
import { raise, raiseOnFrameFocus } from "../windows/stack";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PLAY } from "@/lib/play/games";
import { useSite } from "../SiteProvider";
import { Icon as Ic } from "../Glyph";
import "../play/play.css";
import Boundary from "./Boundary";

// Each toy is its own chunk, so Web Audio and canvas code only load when its tab first opens.
/** Marks a toy whose code is still loading, so Wingsuit waits for its controls instead of planning without them. */
const Busy = () => <span hidden aria-busy="true" />;
const Records = dynamic(() => import("../play/Records"), { ssr: false, loading: Busy });
const Artboard = dynamic(() => import("../play/Artboard"), { ssr: false, loading: Busy });
const Darkroom = dynamic(() => import("../play/Darkroom"), { ssr: false, loading: Busy });
const Galton = dynamic(() => import("../play/Galton"), { ssr: false, loading: Busy });
const Morph = dynamic(() => import("../play/Morph"), { ssr: false, loading: Busy });
const GAME_VIEWS = {
  typeracer: dynamic(() => import("../play/TypeRacer"), { ssr: false, loading: Busy }),
  angle: dynamic(() => import("../play/Angle"), { ssr: false, loading: Busy }),
  dots: dynamic(() => import("../play/Dots"), { ssr: false, loading: Busy }),
  center: dynamic(() => import("../play/CenterDiv"), { ssr: false, loading: Busy }),
} as const;

const indexOf = (id?: string) => Math.max(0, PLAY.findIndex((p) => p.id === id));
const toyFailed = <p className="play-pane" role="alert">This toy hit an error. The other tabs still work.</p>;

/** The Play window: a draggable, non-modal window with one tab per toy. Only the open tab is mounted (the Artboard stays once visited so a drawing survives a tab switch). */
export default function PlayWindow({ initialId }: { initialId?: string }) {
  const { close: closeLayer, layers } = useSite();
  const close = () => closeLayer("play");
  const [idx, setIdx] = useState(() => indexOf(initialId));
  const [prevInitial, setPrevInitial] = useState(initialId);
  const [prevOpened, setPrevOpened] = useState(layers.play);
  const [artSeen, setArtSeen] = useState(PLAY[indexOf(initialId)].id === "artboard");
  const win = useRef<HTMLElement>(null);
  const tabs = useRef<HTMLElement>(null);
  const drag = useRef<[number, number] | null>(null);

  // A data-play click on another toy while the window is open retargets the tab.
  // The layer is a new object on every open, so asking for the toy already named (the agent's operate after the visitor
  // moved to another tab) brings its tab back too; an open that names no toy leaves the tab alone.
  if (initialId !== prevInitial || layers.play !== prevOpened) {
    setPrevInitial(initialId); setPrevOpened(layers.play);
    if (initialId) setIdx(indexOf(initialId));
  }
  const active = PLAY[idx].id;
  if (active === "artboard" && !artSeen) setArtSeen(true);

  // Centres the window on first open (desktop only; phones get the CSS bottom sheet), then brings it in front of any
  // window already open (without the raise it sat under an open case or composer). Offset sizes ignore the opening scale animation.
  useLayoutEffect(() => {
    const w = win.current;
    if (!w) return;
    if (innerWidth > 640) {
      const ww = w.offsetWidth, wh = w.offsetHeight;
      w.style.left = Math.max(8, Math.min(innerWidth - ww - 8, (innerWidth - ww) / 2)) + "px";
      w.style.top = Math.max(innerHeight - wh - 8 >= 76 ? 76 : 8, Math.min(innerHeight - wh - 8, (innerHeight - wh) / 2)) + "px";
    }
    raise(w);
  }, []);

  useEffect(() => (win.current ? raiseOnFrameFocus(win.current) : undefined), []);

  // Puts keyboard focus on the open tab so Escape and arrow keys work immediately, and hands it back to the opener on close.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    return () => { prev?.focus?.({ preventScroll: true }); };
  }, []);

  // Opened again with the same toy while open (a new layer object, same key): come forward, as Window does.
  const firstOpened = useRef(layers.play);
  useEffect(() => {
    const w = win.current;
    if (!w || layers.play === firstOpened.current) return;
    raise(w);
    tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [layers.play]);

  /** Esc closes the window (except inside the Artboard, where Excalidraw uses it); preventDefault marks it consumed
   *  so the agent dock doesn't also close. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element).closest(".artboard")) return;
    e.preventDefault();
    close();
  };

  /** Roving tabindex: arrows/Home/End move focus and select (automatic activation). */
  const onTabKey = (e: React.KeyboardEvent) => {
    const to = { ArrowRight: (idx + 1) % PLAY.length, ArrowLeft: (idx + PLAY.length - 1) % PLAY.length, Home: 0, End: PLAY.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setIdx(to);
    tabs.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };

  const View = (GAME_VIEWS as Record<string, React.ComponentType | undefined>)[active];
  return (
    <section ref={win} className="win play-win front" data-win="play" aria-label="Play" onPointerDownCapture={(e) => raise(e.currentTarget)} onKeyDown={onKeyDown}>
      <header
        className="win-bar"
        onPointerDown={(e) => {
          const w = win.current;
          if (!w || (e.target as Element).closest("button") || innerWidth <= 640) return;
          drag.current = [e.clientX - w.offsetLeft, e.clientY - w.offsetTop];
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const w = win.current, d = drag.current;
          if (!w || !d) return;
          w.style.left = Math.max(80 - w.offsetWidth, Math.min(innerWidth - 80, e.clientX - d[0])) + "px";
          w.style.top = Math.max(8, Math.min(innerHeight - 48, e.clientY - d[1])) + "px";
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        <span className="win-title"><Ic name="gamepad-2" />Play</span>
        <nav className="play-tabs" ref={tabs} role="tablist" aria-label="Toys" onKeyDown={onTabKey}>
          {PLAY.map((p, i) => (
            <button key={p.id} type="button" role="tab" id={`play-tab-${p.id}`} aria-selected={i === idx} aria-controls="play-panel" tabIndex={i === idx ? 0 : -1} title={p.desc} onClick={() => setIdx(i)}>
              <Ic name={p.icon} /><span>{p.name}</span>
            </button>
          ))}
        </nav>
        <span className="win-actions"><button type="button" className="ui-ic" aria-label="Close" onClick={close}><Ic name="x" /></button></span>
      </header>
      <div className="play-body" id="play-panel" role="tabpanel" aria-labelledby={`play-tab-${active}`}>
        {/* each toy in its own boundary: one that throws shows a note in its tab, the window and other tabs keep working */}
        {artSeen && <Boundary name="artboard" fallback={active === "artboard" && toyFailed}><Artboard hidden={active !== "artboard"} /></Boundary>}
        <Boundary key={active} name={`play:${active}`} fallback={toyFailed}>
          {active === "records" && <div className="play-pane" data-pane="records"><Records /></div>}
          {active === "darkroom" && <div className="play-pane" data-pane="darkroom"><Darkroom /></div>}
          {active === "galton" && <div className="play-pane" data-pane="galton"><Galton /></div>}
          {active === "morph" && <div className="play-pane" data-pane="morph"><Morph /></div>}
          {View && <div className="play-pane" data-pane="game"><div className="gf-body"><View /></div></div>}
        </Boundary>
      </div>
    </section>
  );
}

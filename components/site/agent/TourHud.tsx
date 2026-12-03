"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../Glyph";
import { tourControl, useTour } from "./tour";
import "./tour.css";

/** Gap between the HUD and the top of the agent dock (px). */
const GAP = 8;
/** Where the HUD sits above the bottom edge when the chat floats elsewhere (px, plus GAP). */
const BOTTOM = 16;

/** The running tour's pill, floating just above the agent dock: "Tour 3/6 · Work" with pause or resume, next and stop.
 *  Typed tours also show the current line, since on a phone the chat is out of the way. Portalled to <body> so it
 *  stays above the case sheet a stop opens (the dock sits below it). Unmounting the dock stops the tour. */
export default function TourHud() {
  const t = useTour();
  const box = useRef<HTMLDivElement>(null);
  const shown = t !== null;

  // Sits on the dock's top edge, which moves as the panel opens, grows, goes full screen or floats.
  useLayoutEffect(() => {
    const el = box.current, dock = document.querySelector<HTMLElement>(".agent");
    if (!el || !dock) return;
    // a chat floated aside (a tour moves it there on a laptop) has left the bottom edge: the HUD keeps to that edge
    const place = () => {
      const top = dock.dataset.detached === "true" ? innerHeight - BOTTOM : dock.getBoundingClientRect().top;
      el.style.bottom = `${Math.min(innerHeight - 56, innerHeight - top + GAP)}px`;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(dock);
    addEventListener("resize", place);
    return () => { ro.disconnect(); removeEventListener("resize", place); };
  }, [shown]); // measured when it appears, then kept in place by the observer

  useEffect(() => () => { tourControl("stop"); }, []);

  if (!t) return null;
  return createPortal(
    <div className="tour-hud" ref={box} role="group" aria-label="Tour" data-paused={t.paused || undefined}>
      {!t.voice && <p className="th-line">{t.line}</p>}
      <span className="th-pill">
        <span className="th-label" role="status" aria-live="polite">Tour {t.i + 1}/{t.n} · {t.label}{t.paused ? " · paused" : ""}</span>
        <button type="button" className="th-btn" aria-label={t.paused ? "Resume the tour" : "Pause the tour"} title={t.paused ? "Resume" : "Pause"}
          onClick={() => tourControl(t.paused ? "resume" : "pause")}><Icon name={t.paused ? "play" : "pause"} /></button>
        <button type="button" className="th-btn" aria-label="Next stop" title="Next" onClick={() => tourControl("next")}><Icon name="chevron-right" /></button>
        <button type="button" className="th-btn" aria-label="Stop the tour" title="Stop (Esc twice)" onClick={() => tourControl("stop")}><Icon name="x" /></button>
      </span>
    </div>,
    document.body,
  );
}

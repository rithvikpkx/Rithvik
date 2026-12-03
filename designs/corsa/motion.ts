"use client";
import { useEffect, type RefObject } from "react";
import { IDLE_RPM, MAX_RPM, deltaText, lapClock, revLights, rpmUnit } from "./telemetry";
import type { Garage, Telemetry } from "./scene";
import { release as releaseShaderContext, voiceLevel } from "@/lib/shader/runtime";

/** The living site: at most this many revs are added by RAG's voice (15% of the gauge's working range). */
const VOICE_REVS = 0.15 * (MAX_RPM - IDLE_RPM);

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** Corsa's mount(): opens the three.js garage in the hero (lazy: three.js and the model load only now, never under
 *  calm), shows the loading state until the first frame, feeds the instruments (rev lights, gear, rpm, lap timing,
 *  the tach around the portrait) from the turntable, and tears the scene down completely on unmount, on a switch
 *  to performance mode, or on failure (the designed still stays). */
export function useCorsaMotion(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    const stage = el?.querySelector<HTMLElement>("#co-stage"), hero = el?.querySelector<HTMLElement>("#top");
    if (!el || !stage || !hero) return;
    const $ = <T extends Element>(s: string) => el.querySelector<T>(s);
    const hud = $<HTMLElement>(".co-hud"), tach = $<HTMLElement>(".co-tach");
    const gearEl = $<HTMLElement>("#co-gear"), rpmEl = $<HTMLElement>("#co-rpm"), lapEl = $<HTMLElement>("#co-lap"), dEl = $<HTMLElement>("#co-delta"), nEl = $<HTMLElement>("#co-lapn");

    let garage: Garage | null = null, opening = false, alive = true, lastTxt = 0, lastU = -1;
    let loading: AbortController | null = null; // the load in flight: aborted by close(), so a switch away stops it
    /** Writes one frame of telemetry: the needle and rev lights every frame (CSS vars on two small elements), the
     *  numbers at a dash-display rate. */
    const show = (t: Telemetry) => {
      const rpm = Math.min(MAX_RPM, t.rpm + voiceLevel() * VOICE_REVS); // RAG's voice lifts the needle and the readout (never the rev lights); 0 outside voice mode
      const u = rpmUnit(rpm);
      if (Math.abs(u - lastU) > 0.002) {
        lastU = u;
        hud?.style.setProperty("--rpm", u.toFixed(3));
        hud?.style.setProperty("--lit", String(revLights(t.rpm)));
        tach?.style.setProperty("--rpm", u.toFixed(3));
        hud?.toggleAttribute("data-limit", t.rpm > MAX_RPM * 0.95); // on the limiter: the rev lights flash
      }
      const now = performance.now();
      if (now - lastTxt < 90) return;
      lastTxt = now;
      if (gearEl) gearEl.textContent = String(t.gear);
      if (rpmEl) rpmEl.textContent = String(Math.round(rpm / 10) * 10);
      if (lapEl) lapEl.textContent = lapClock(t.lap.t);
      if (nEl) nEl.textContent = String(t.lap.n + 1).padStart(2, "0");
      if (dEl && t.lap.n > 0) {
        dEl.textContent = t.lap.n > 1 ? deltaText(t.lap.delta) : lapClock(t.lap.last);
        dEl.dataset.k = t.lap.fast ? "best" : t.lap.delta < 0 ? "up" : "down";
      }
    };

    /** Loads three.js + the car and starts the turntable, unless calm or already open. */
    const open = async () => {
      if (garage || opening || calm()) return;
      opening = true;
      releaseShaderContext(); // the shared runtime kept its idle context after the last look; three.js brings its own
      const ac = (loading = new AbortController());
      stage.dataset.state = "loading";
      try {
        const { openGarage } = await import("./scene");
        if (!alive || calm() || ac.signal.aborted) { opening = false; delete stage.dataset.state; return; }
        const g = await openGarage({
          host: stage, input: hero, signal: ac.signal,
          onProgress: (p) => stage.style.setProperty("--load", p.toFixed(3)),
          onReady: () => { stage.dataset.state = "live"; },
          onFrame: show,
        });
        if (!alive || calm() || ac.signal.aborted) g.dispose(); else garage = g;
      } catch (e) {
        // an abort is ours (switched away or performance mode on): close() already reset the stage
        if (!ac.signal.aborted) { console.warn("[corsa] garage unavailable, keeping the still", e); stage.dataset.state = "still"; }
      }
      if (loading === ac) loading = null;
      opening = false;
      // performance mode went on and off again while the aborted load was settling: start the load that toggle wanted
      if (ac.signal.aborted && alive && !calm() && !garage) void open();
    };
    /** Tears the scene down (or stops a load still in flight) and returns to the still. */
    const close = () => {
      loading?.abort(); loading = null;
      garage?.dispose(); garage = null;
      delete stage.dataset.state;
      hud?.style.removeProperty("--rpm"); hud?.style.removeProperty("--lit"); tach?.style.removeProperty("--rpm");
    };

    open();
    // performance mode can be toggled at any time: close the garage for it, reopen when it is turned off
    const mo = new MutationObserver(() => { if (calm()) close(); else open(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => { alive = false; mo.disconnect(); close(); };
  }, [root]);
}

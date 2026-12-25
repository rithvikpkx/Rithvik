"use client";
// Pinscreen, Core Memory's portrait effect: click the portrait and it is pressed into a pin-art screen. A wave from
// the click raises about nine hundred steel pins, each to the height of the photo's brightness under it; the pointer
// is the lamp and a fingertip (pins under it are pushed in and creep back); a second click drops them and the
// untouched photo closes back over.
//
// Where it is drawn: in the hero's own shader, the page's one WebGL context (meta.ts `pins()`), never a second
// context or an effect canvas. The hero canvas already lies behind the portrait, so while the effect is on the photo
// is masked away from the click outward (fx.css) and the pins show through its round window. The shared runtime has
// no texture inputs, so the photo reaches the shader as numbers: pins.ts turns its brightness into one height per
// pin, runs the springs, shades each pin, and packs the lot into the `u_pin` uniform array, re-uploaded only on
// frames where something moved. The one 2D canvas here is a 72px scratch surface, never attached to the page, used
// once to read the photo's pixels (there is no other way to read an image back). Nothing loads or runs until the
// first click; at rest the photo is not masked, filtered or covered.
import { useEffect, useRef, useState } from "react";
import PhotoFx, { PHOTO_SRC } from "@/components/site/kinetic/PhotoFx";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import type { UniformValue } from "@/lib/shader/runtime";
import { NVEC, REST, SPAN, lean, makePins, packPins, sampler, settle, stepPins, tonePins, wave, type Pins } from "./pins";
import "./fx.css";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");
const OFF: [number, number, number, number] = [0, 0, 0, 0];
const CLOSE = 1000; // ms after a release before the pass is switched off: the photo's mask has closed by then
const LUM = "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";

type SetUniform = (name: string, value: UniformValue) => boolean;
type Engine = { toggle: (on: boolean, at: [number, number]) => void; destroy: () => void };

/** Loads the portrait and returns its brightness as a function of position (0..1 both ways), read from a 72px
 *  copy cropped square about the centre, as the page shows it. */
async function readPhoto(): Promise<(u: number, v: number) => number> {
  const img = new Image();
  img.src = PHOTO_SRC;
  await img.decode();
  const N = 72, cv = document.createElement("canvas"), side = Math.min(img.naturalWidth, img.naturalHeight);
  cv.width = cv.height = N;
  const g = cv.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("no 2d context");
  g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, N, N);
  const lum = sampler(g.getImageData(0, 0, N, N).data, N);
  cv.width = cv.height = 0; // let the scratch surface go at once
  return lum;
}

/** The live half of the effect for one portrait button: owns the pins, the lamp and the fingertip, runs one rAF only
 *  while something is moving, and writes the shader's pinscreen uniforms. `host` is the hero canvas's box, which the
 *  photo's disc is measured against. */
function engine(btn: HTMLElement, host: HTMLElement, pins: Pins, set: SetUniform): Engine {
  const buf = new Float32Array(NVEC * 4); // the runtime keeps this reference: refilled in place, re-sent to ask for a frame
  const lamp = { ...REST }, goal = { ...REST };
  const hero = btn.closest<HTMLElement>("#top") ?? host;
  let on = false, raf = 0, last = 0, closeT = 0;
  let finger: { x: number; y: number } | null = null;

  /** The photo's disc in the canvas's CSS pixels. */
  const disc = (): [number, number, number] => {
    const b = btn.getBoundingClientRect(), h = host.getBoundingClientRect();
    return [b.left + b.width / 2 - h.left, b.top + b.height / 2 - h.top, b.width / 2];
  };
  /** Shades and packs the pins for the lamp where it is now, and asks the shader for a frame. */
  const push = () => {
    tonePins(pins, lamp.x, lamp.y);
    packPins(pins, buf);
    set("u_lean", lean(lamp.x, lamp.y));
    set("u_pin", buf);
  };
  const tick = (now: number) => {
    raf = 0;
    const dt = Math.min(0.033, last ? (now - last) / 1000 : 0.016), e = Math.min(1, dt * 10);
    last = now;
    lamp.x += (goal.x - lamp.x) * e; lamp.y += (goal.y - lamp.y) * e;
    let live = Math.abs(goal.x - lamp.x) + Math.abs(goal.y - lamp.y) > 0.03;
    if (stepPins(pins, now, dt, on, finger)) live = true;
    push();
    if (live) raf = requestAnimationFrame(tick); else last = 0;
  };
  const wake = () => { if (!raf && !calm()) raf = requestAnimationFrame(tick); };

  const onMove = (ev: PointerEvent) => {
    if (!on || calm()) return;
    const b = btn.getBoundingClientRect(), x = ((ev.clientX - b.left) / b.width) * SPAN, y = ((ev.clientY - b.top) / b.height) * SPAN;
    goal.x = x; goal.y = y;
    finger = Math.hypot(x - SPAN / 2, y - SPAN / 2) < SPAN / 2 ? { x, y } : null;
    wake();
  };
  const onLeave = () => { finger = null; goal.x = REST.x; goal.y = REST.y; if (on) wake(); };
  const onUp = (ev: PointerEvent) => { if (ev.pointerType === "touch") onLeave(); };
  const ro = new ResizeObserver(() => { if (btn.dataset.cmPin) set("u_pt", [...disc(), 1]); });
  ro.observe(host); ro.observe(btn);
  hero.addEventListener("pointermove", onMove);
  hero.addEventListener("pointerleave", onLeave);
  hero.addEventListener("pointerup", onUp);
  hero.addEventListener("pointercancel", onLeave);

  return {
    toggle(next, at) {
      on = next;
      clearTimeout(closeT);
      btn.style.setProperty("--cm-ox", `${(at[0] * 100).toFixed(1)}%`);
      btn.style.setProperty("--cm-oy", `${(at[1] * 100).toFixed(1)}%`);
      if (calm()) { // no wave, no spring: the finished relief, or the photo, at once
        cancelAnimationFrame(raf); raf = 0; last = 0;
        Object.assign(lamp, REST); Object.assign(goal, REST); finger = null;
        settle(pins, on);
        set("u_pt", on ? [...disc(), 1] : OFF);
        push();
        if (on) btn.dataset.cmPin = "on"; else delete btn.dataset.cmPin;
        return;
      }
      wave(pins, performance.now(), at[0] * SPAN, at[1] * SPAN);
      set("u_pt", [...disc(), 1]);
      if (on) {
        btn.dataset.cmPin = "off";
        void btn.offsetWidth; // commit the closed mask, so the opening is a transition from it
        btn.dataset.cmPin = "on";
      } else {
        btn.dataset.cmPin = "off"; // the pins fall first, then the photo closes over them (the delay is in fx.css)
        closeT = window.setTimeout(() => { if (!on) { set("u_pt", OFF); delete btn.dataset.cmPin; } }, CLOSE);
      }
      wake();
    },
    destroy() {
      cancelAnimationFrame(raf); clearTimeout(closeT); ro.disconnect();
      hero.removeEventListener("pointermove", onMove); hero.removeEventListener("pointerleave", onLeave);
      hero.removeEventListener("pointerup", onUp); hero.removeEventListener("pointercancel", onLeave);
      set("u_pt", OFF);
      delete btn.dataset.cmPin;
      btn.style.removeProperty("--cm-ox"); btn.style.removeProperty("--cm-oy");
    },
  };
}

/** Builds the engine for a portrait, or null when the shader's pinscreen pass is not there to draw it (no WebGL, a
 *  GPU that could not link the program, the photo failing to load). */
async function boot(btn: HTMLElement, set: SetUniform): Promise<Engine | null> {
  const host = document.getElementById("cm-plane");
  if (!host || !set("u_pt", OFF) || !set("u_pin", new Float32Array(NVEC * 4))) return null;
  try { return engine(btn, host, makePins(await readPhoto()), set); } catch { return null; }
}

/** Core Memory's portrait effect: Pinscreen (see the note at the top of this file). It renders only a small caption;
 *  the relief itself is drawn by the hero shader behind the masked photo. Without that pass it falls back to a still
 *  made from SVG filter primitives through the shared PhotoFx: the photo in steel tones behind a plate of pin heads. */
export default function CoreMemoryPortrait({ on }: { on: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const eng = useRef<Engine | null>(null);
  const at = useRef<[number, number]>([0.5, 0.5]); // where the last press landed on the photo (0..1)
  const live = useRef(on);
  const [plain, setPlain] = useState(false); // true once the shader pass turned out to be unavailable
  const setUniform = useShaderUniforms();

  useEffect(() => { live.current = on; }, [on]);

  // remember where a press lands (the wave starts there), and keep a drag across the pins from counting as a click
  useEffect(() => {
    const btn = anchor.current?.parentElement;
    if (!btn) return;
    let moved = 0, px = 0, py = 0, down = false;
    const onDown = (ev: PointerEvent) => {
      const b = btn.getBoundingClientRect(), c = (v: number) => Math.max(0, Math.min(1, v));
      at.current = [c((ev.clientX - b.left) / b.width), c((ev.clientY - b.top) / b.height)];
      moved = 0; px = ev.clientX; py = ev.clientY; down = true;
    };
    const onMove = (ev: PointerEvent) => {
      if (!down) return;
      moved += Math.abs(ev.clientX - px) + Math.abs(ev.clientY - py); px = ev.clientX; py = ev.clientY;
    };
    const onUp = () => { down = false; };
    const onClick = (ev: MouseEvent) => {
      if (live.current && eng.current && moved > 14) ev.stopPropagation(); // that was a fingertip dragged over the pins
      else if (!ev.detail) at.current = [0.5, 0.5]; // a keyboard press: the wave starts at the centre
      moved = 0;
    };
    btn.addEventListener("pointerdown", onDown);
    btn.addEventListener("pointermove", onMove);
    btn.addEventListener("click", onClick); // on the button itself, so it runs before React's delegated handler
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onUp);
    return () => {
      btn.removeEventListener("pointerdown", onDown); btn.removeEventListener("pointermove", onMove); btn.removeEventListener("click", onClick);
      removeEventListener("pointerup", onUp); removeEventListener("pointercancel", onUp);
    };
  }, []);

  // each click: the first one loads the photo and builds the engine, every one after just toggles it
  useEffect(() => {
    const btn = anchor.current?.parentElement;
    if (!btn || plain) return;
    if (eng.current) { eng.current.toggle(on, at.current); return; }
    if (!on) return; // never pressed: nothing has been loaded, masked or drawn
    let stale = false;
    boot(btn, setUniform).then((e) => {
      if (stale) { e?.destroy(); return; }
      if (!e) { setPlain(true); return; }
      eng.current = e;
      e.toggle(true, at.current);
    });
    return () => { stale = true; };
  }, [on, plain, setUniform]);

  useEffect(() => () => { eng.current?.destroy(); eng.current = null; }, []);

  return (
    <>
      <span ref={anchor} className="cm-pin" data-on={on && !plain ? "" : undefined} aria-hidden="true"><b>pinscreen</b></span>
      {plain && (
        <PhotoFx on={on} look="corememory" label="pinscreen" filter={<>
          <feColorMatrix type="matrix" values={LUM} />
          <feComponentTransfer>
            <feFuncR type="table" tableValues=".078 .232 .386 .58 .816 1" />
            <feFuncG type="table" tableValues=".094 .26 .427 .623 .848 1" />
            <feFuncB type="table" tableValues=".118 .297 .476 .673 .888 1" />
          </feComponentTransfer>
        </>}>
          <span className="cm-pfx-plate" />
        </PhotoFx>
      )}
    </>
  );
}

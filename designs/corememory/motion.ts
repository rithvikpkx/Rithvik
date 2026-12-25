"use client";
import { useEffect, type RefObject } from "react";
import { useShaderUniforms } from "@/components/site/ShaderCanvas";
import { PHOTO, VIEW } from "@/components/site/tether/geometry";
import { BYTES, board, byteOf, cellAt, encode, flip, glyph, layout, memUniform, word, type Plane } from "./plane";

/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

const STEP = 2000; // ms between words while the plane reads itself
const SWEEP = 640; // ms the pulse takes to cross a word
const FLIP = 340; // ms a core takes to turn over
const LINGER = 1400; // ms the loupe stays over a core flipped by touch
const STILL = 5; // the byte the calm still shows being read
const REST_AFTER = 4000; // ms a motionless pointer keeps its word's pulse looping
const NO_FLIP: [number, number, number, number] = [-1, -1, 0, 0];
/** Things the loupe yields to and a tap must not flip a core through. */
const TAKEN = "a, button, input, textarea, select, label, .pt-photo, .cl-node";

/** Core Memory's mount(): lays the plane out in the hero and keeps the shader's uniforms in step with it. The plane
 *  reads itself one word at a time (a pulse crosses the word, then rests; `.cm-read` prints the byte); over the plane
 *  a fine pointer becomes the loupe and reads the word under it continuously; a press flips the core under it,
 *  rewriting the stored name. The shader is drawn on demand, so the single rAF here runs only while something is
 *  changing, and the read timer only while the hero is on screen. Calm: one still (a word mid-read, the loupe at
 *  rest on the plane); a press still flips its core, instantly. Everything is undone on unmount. */
export function useCoreMemoryMotion(root: RefObject<HTMLElement | null>, text: string) {
  const setUniform = useShaderUniforms();
  useEffect(() => {
    const el = root.current, hero = el?.querySelector<HTMLElement>("#top"), host = el?.querySelector<HTMLElement>("#cm-plane");
    if (!el || !hero || !host) return;
    const codes = encode(text);
    if (!setUniform("u_mem", memUniform(codes))) return; // no WebGL: corememory.css shows the plain mount
    const read = el.querySelector<HTMLElement>(".cm-read"), wordEl = read?.querySelector<HTMLElement>(".cm-read-w");
    const chars = Array.from(read?.querySelectorAll<HTMLElement>(".cm-read-s i") ?? []);
    const wide = matchMedia("(min-width: 861px)"); // below this the hero stacks (layout.css)

    let plane: Plane | null = null;
    let alive = true, raf = 0, last = 0, timer = 0, lingerT = 0, visible = true;
    let auto = 0, hover = -1, shown = -1, travel = 0, sweepAt = 0, movedAt = 0; // the word being read and where its pulse is
    let turning: { row: number; col: number; old: number; t0: number } | null = null;
    const loupe = { x: 0, y: 0, tx: 0, ty: 0, a: 0, want: 0 };

    /** Prints the decoded string with one character marked, and that byte's bits, hex and glyph. */
    const print = (byte: number) => {
      shown = byte;
      chars.forEach((s, i) => { const g = glyph(codes[i]); if (s.textContent !== g) s.textContent = g; s.toggleAttribute("data-on", i === byte); });
      if (wordEl) wordEl.textContent = word(codes[byte]);
    };

    /** Sends the frame's state to the shader (each call asks it for one frame). */
    const send = (byte: number) => {
      setUniform("u_read", [byte >> 1, byte & 1, travel, 1]);
      setUniform("u_loupe", [loupe.x, loupe.y, (plane?.lens ?? 0) * loupe.a * (2 - loupe.a), loupe.a]); // it grows out of the pointer
      if (byte !== shown) print(byte);
    };

    /** The calm still: one word mid-read and the loupe resting on the plane. */
    const still = () => {
      cancelAnimationFrame(raf); raf = 0; last = 0;
      turning = null; hover = -1; travel = 0.4;
      setUniform("u_flip", NO_FLIP);
      if (plane) {
        const x = plane.x + 5.5 * plane.pitch, y = plane.y + 2.5 * plane.pitch;
        Object.assign(loupe, { x, y, tx: x, ty: y, a: 1, want: 1 });
      }
      hero.removeAttribute("data-cm-loupe");
      send(STILL);
    };

    const tick = (now: number) => {
      raf = 0;
      if (calm()) { still(); return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      let live = false;
      // the loupe eases in and out and trails the pointer a little, like something with weight
      loupe.a += (loupe.want - loupe.a) * (1 - Math.exp(-dt * 10));
      if (Math.abs(loupe.want - loupe.a) < 0.004) loupe.a = loupe.want; else live = true;
      const dx = loupe.tx - loupe.x, dy = loupe.ty - loupe.y, e = 1 - Math.exp(-dt * 22);
      if (Math.abs(dx) + Math.abs(dy) > 0.25) { loupe.x += dx * e; loupe.y += dy * e; live = true; }
      // the read pulse: looping under the pointer, or one pass over the word the plane is reading
      if (hover >= 0) {
        const t = travel + dt * 0.9;
        if (t >= 1 && now - movedAt > REST_AFTER) travel = 1.16; // a pointer left lying on the plane: finish the pass, then rest
        else if (travel <= 1) { travel = t % 1; live = true; }
      }
      else if (sweepAt) {
        const u = (now - sweepAt) / SWEEP;
        travel = -0.14 + 1.3 * Math.min(1, u); // from just before the word to just past it, where it rests unlit
        if (u < 1) live = true; else sweepAt = 0;
      }
      if (turning) {
        const q = (now - turning.t0) / FLIP;
        if (q < 1) { setUniform("u_flip", [turning.col, turning.row, Math.max(q, 0.001), turning.old]); live = true; }
        else { turning = null; setUniform("u_flip", NO_FLIP); }
      }
      send(hover >= 0 ? hover : auto);
      if (live) raf = requestAnimationFrame(tick); else last = 0;
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

    /** The plane reads its next word (skipped while the pointer is reading one). */
    const next = () => {
      if (hover >= 0 || calm()) return;
      auto = (auto + 1) % BYTES;
      sweepAt = performance.now();
      wake();
    };
    /** Runs the read timer only while the hero is on screen, the tab is shown and motion is allowed. */
    const sync = () => {
      clearInterval(timer); timer = 0;
      if (calm()) { still(); return; }
      if (loupe.want && hover < 0 && !hero.hasAttribute("data-cm-loupe")) loupe.want = 0; // leaving the still: the loupe lifts
      if (visible && !document.hidden) timer = window.setInterval(next, STEP);
      wake();
    };

    /** Measures the hero and places the plane and its read-out. */
    const measure = () => {
      const h = host.getBoundingClientRect(), fig = hero.querySelector<HTMLElement>(".pt")?.getBoundingClientRect();
      if (!alive || !h.width || !fig) return; // `alive`: the fonts promise may land after a switch to another look
      // the copy's ink, not its column: the name by its letter cells, the two lines by their text (their boxes span
      // the column), the pill by its own box
      const range = document.createRange();
      let copyRight = 0;
      const reach = (r: DOMRect) => { copyRight = Math.max(copyRight, r.right - h.left); };
      const cells = hero.querySelectorAll<HTMLElement>(".ly-name .kn-l");
      (cells.length ? cells : hero.querySelectorAll<HTMLElement>(".ly-name [data-edit]")).forEach((n) => reach(n.getBoundingClientRect()));
      hero.querySelectorAll<HTMLElement>(".ly-status, .ly-line").forEach((n) => { range.selectNodeContents(n); reach(range.getBoundingClientRect()); });
      hero.querySelectorAll<HTMLElement>(".ly-recruit").forEach((n) => reach(n.getBoundingClientRect()));
      // the photo from the figure (tether/geometry.ts), so its entrance scale does not move the plane
      const s = fig.width / VIEW.w, fl = fig.left - h.left, ft = fig.top - h.top;
      plane = layout({
        w: h.width, h: h.height, head: el.querySelector<HTMLElement>(".ly-head")?.offsetHeight ?? 64, copyRight,
        photo: { cx: fl + PHOTO.cx * s, cy: ft + PHOTO.cy * s, r: PHOTO.r * s }, figure: { left: fl, top: ft, right: fl + fig.width, bottom: ft + fig.height }, tall: !wide.matches,
      });
      setUniform("u_plane", [plane.x, plane.y, plane.pitch, 0]);
      if (read) {
        const b = board(plane);
        read.style.setProperty("--x", `${b.left.toFixed(1)}px`);
        read.style.setProperty("--y", `${(b.bottom + 16).toFixed(1)}px`);
        read.style.setProperty("--w", `${(b.right - b.left).toFixed(1)}px`);
        read.dataset.live = "";
      }
      if (calm()) still(); else wake();
    };

    const at = (ev: PointerEvent): [number, number] => { const r = host.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const free = (ev: Event) => !(ev.target as Element | null)?.closest?.(TAKEN);
    const onMove = (ev: PointerEvent) => {
      if (!plane || ev.pointerType === "touch" || calm()) return;
      const [x, y] = at(ev), b = board(plane), m = plane.lens * 0.6;
      movedAt = performance.now();
      const near = free(ev) && x > b.left - m && x < b.right + m && y > b.top - m && y < b.bottom + m;
      if (near) {
        if (loupe.a < 0.02) { loupe.x = x; loupe.y = y; } // it lands where the pointer is, not where it last was
        loupe.tx = x; loupe.ty = y;
      }
      loupe.want = near ? 1 : 0;
      hero.toggleAttribute("data-cm-loupe", near);
      const c = near ? cellAt(plane, x, y) : null;
      if (!c && hover >= 0) travel = 1.16; // off the word: its wire goes back to rest
      if (c && travel > 1) travel = 0; // onto a word (or moving again on one): its pulse starts over
      hover = c ? byteOf(c.row, c.col) : -1;
      wake();
    };
    const onLeave = () => { loupe.want = 0; hover = -1; hero.removeAttribute("data-cm-loupe"); wake(); };
    const onDown = (ev: PointerEvent) => {
      if (!plane || ev.button > 0 || !free(ev)) return;
      const [x, y] = at(ev), c = cellAt(plane, x, y);
      if (!c || (turning && turning.row === c.row && turning.col === c.col)) return;
      const old = flip(codes, c.row, c.col);
      setUniform("u_mem", memUniform(codes));
      auto = byteOf(c.row, c.col); // the word just written is the one read next
      print(hover >= 0 ? hover : auto);
      if (calm()) { send(STILL); return; }
      turning = { ...c, old, t0: performance.now() };
      sweepAt = performance.now();
      if (ev.pointerType === "touch") { // no hover on touch: the loupe drops on the flipped core, then lifts
        Object.assign(loupe, { x, y, tx: x, ty: y, want: 1 });
        clearTimeout(lingerT);
        lingerT = window.setTimeout(() => { loupe.want = 0; wake(); }, LINGER);
      }
      wake();
    };

    measure();
    sweepAt = performance.now(); // the first word is read at once
    const ro = new ResizeObserver(measure);
    ro.observe(hero);
    const io = new IntersectionObserver(([en]) => { visible = !!en?.isIntersecting; sync(); });
    io.observe(host);
    const mo = new MutationObserver(sync); // performance mode toggled
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", sync);
    wide.addEventListener("change", measure);
    document.addEventListener("visibilitychange", sync);
    document.fonts?.ready.then(measure); // the name's width decides where the plane may start
    hero.addEventListener("pointermove", onMove);
    hero.addEventListener("pointerleave", onLeave);
    hero.addEventListener("pointerdown", onDown);
    return () => {
      alive = false;
      cancelAnimationFrame(raf); clearInterval(timer); clearTimeout(lingerT);
      ro.disconnect(); io.disconnect(); mo.disconnect();
      mq.removeEventListener("change", sync); wide.removeEventListener("change", measure);
      document.removeEventListener("visibilitychange", sync);
      hero.removeEventListener("pointermove", onMove); hero.removeEventListener("pointerleave", onLeave); hero.removeEventListener("pointerdown", onDown);
      hero.removeAttribute("data-cm-loupe");
      if (read) delete read.dataset.live;
    };
  }, [root, text, setUniform]);
}

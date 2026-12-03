"use client";
// Piecewise, Dev Board's portrait effect: click the chip and the photo on its lid is diced into square die, like a
// wafer. They arrive scattered and assemble from the centre outward; after that the die near the pointer slide a
// square away, flip over to a bare gold die or borrow a neighbour's piece of the picture, and go home when it leaves.
// A second click closes the wafer over the untouched photo.
//
// No canvas: every die is a small element showing its slice of the photo as a CSS background, inside the shared
// PhotoFx layer. pieces.ts decides what each die should be doing; this file writes that as CSS variables, at most
// once per pointer frame and only for the die that changed, and CSS transitions do the moving. Nothing loads or
// runs until the first click, and nothing runs while the pointer is still.
import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import PhotoFx, { PHOTO_SRC } from "@/components/site/kinetic/PhotoFx";
import { aim, piece, rng, scatter, wafer, type Target } from "./pieces";
import "./fx.css";

const N = 8; // die per side (fx.css rounds the four corner die by their place in an 8 by 8 wafer)
const SETTLE = 1200; // ms for the opening to finish assembling
/** Calm = reduced motion or performance mode (`html.lite`); read live so toggling takes effect at once. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite");

/** The diced photo. Mounted by PhotoFx on the first click; `on` then opens and closes it. */
function Wafer({ on }: { on: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const set = useRef<((on: boolean) => void) | null>(null);
  const cells = useMemo(() => wafer(N).map((d) => ({ key: `${d.c}-${d.r}`, at: piece(d.c, d.r, N) })), []);

  useEffect(() => {
    const el = ref.current, btn = el?.closest<HTMLElement>(".pt-photo");
    if (!el || !btn) return;
    const dies = Array.from(el.querySelectorAll<HTMLElement>(".dbp-t"));
    const ds = wafer(N), shown: (Target | null)[] = dies.map(() => null);
    let rand = rng(5), raf = 0, timer = 0, live = false, over = false, pc = 0, pr = 0;

    /** Writes one die's target, skipping it when nothing changed since the last write. */
    const write = (i: number, t: Target) => {
      const was = shown[i], d = dies[i];
      if (was && was.ox === t.ox && was.oy === t.oy && was.flip === t.flip && was.sc === t.sc && was.sr === t.sr) return;
      shown[i] = t;
      const [bx, by] = piece(t.sc, t.sr, N);
      d.style.setProperty("--ox", t.ox.toFixed(3)); d.style.setProperty("--oy", t.oy.toFixed(3));
      d.style.setProperty("--bx", bx); d.style.setProperty("--by", by);
      d.toggleAttribute("data-f", t.flip);
      d.toggleAttribute("data-m", t.ox !== 0 || t.oy !== 0); // lifted off the wafer: drawn above its neighbours, with a shadow
    };
    /** One pointer frame: asks pieces.ts where every die should be and writes the ones that moved. */
    const apply = () => { raf = 0; aim(ds, pc, pr, live && over, N, rand).forEach((t, i) => write(i, t)); };
    /** At most one pointer frame per animation frame. */
    const wake = () => { if (!raf) raf = requestAnimationFrame(apply); };

    /** The pointer over the chip, in die from the wafer's corner. */
    const onMove = (e: PointerEvent) => {
      if (!live || calm()) return;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      pc = ((e.clientX - r.left) / r.width) * N; pr = ((e.clientY - r.top) / r.height) * N; over = true;
      wake();
    };
    /** The pointer gone: every die goes home. */
    const onLeave = () => { if (over && !calm()) { over = false; wake(); } };
    /** A lifted finger lets the picture reassemble (a mouse is still there after its button comes up). */
    const onUp = (e: PointerEvent) => { if (e.pointerType !== "mouse") onLeave(); };
    btn.addEventListener("pointermove", onMove);
    btn.addEventListener("pointerleave", onLeave);
    btn.addEventListener("pointerup", onUp);
    btn.addEventListener("pointercancel", onLeave);

    // opens or closes the wafer for a click on the chip
    set.current = (next) => {
      live = next;
      cancelAnimationFrame(raf); raf = 0; clearTimeout(timer);
      dies.forEach((d) => d.style.removeProperty("--dl")); // an opening cut short must not leave its delays behind
      if (!next) { over = false; apply(); return; } // every die home; PhotoFx then closes the layer over the photo
      if (calm()) { // the still: a patch of the collage held open by a pointer that is not there
        rand = rng(5); ds.forEach((d) => { d.inside = false; });
        pc = N * 0.68; pr = N * 0.4; over = true;
        apply();
        return;
      }
      // the opening: place every die scattered with transitions off, commit that, then let them all go home
      const from = scatter(N, rng(12));
      el.setAttribute("data-set", "");
      dies.forEach((d, i) => {
        shown[i] = null;
        d.style.setProperty("--ox", from[i].ox.toFixed(3)); d.style.setProperty("--oy", from[i].oy.toFixed(3));
        d.style.setProperty("--dl", `${from[i].delay}ms`);
        d.toggleAttribute("data-f", from[i].flip); d.setAttribute("data-m", "");
      });
      void el.offsetWidth;
      el.removeAttribute("data-set");
      over = false;
      apply();
      timer = window.setTimeout(() => dies.forEach((d) => d.style.removeProperty("--dl")), SETTLE); // after that the pointer gets an immediate answer
    };

    return () => {
      cancelAnimationFrame(raf); clearTimeout(timer); set.current = null;
      btn.removeEventListener("pointermove", onMove); btn.removeEventListener("pointerleave", onLeave);
      btn.removeEventListener("pointerup", onUp); btn.removeEventListener("pointercancel", onLeave);
    };
  }, []);

  useEffect(() => { set.current?.(on); }, [on]);

  return (
    <span ref={ref} className="dbp" style={{ "--n": N, "--dbp-src": `url(${PHOTO_SRC})` } as CSSProperties}>
      {cells.map((c) => (
        <span key={c.key} className="dbp-t" style={{ "--bx": c.at[0], "--by": c.at[1] } as CSSProperties}><i className="dbp-f" /><i className="dbp-b" /></span>
      ))}
    </span>
  );
}

/** Dev Board's portrait effect: Piecewise (see the note at the top of this file). The untouched photo stays under
 *  the layer the whole time; at rest the die sit exactly on it. */
export default function DevBoardPortrait({ on }: { on: boolean }) {
  return <PhotoFx on={on} look="devboard" label="piecewise" noPhoto><Wafer on={on} /></PhotoFx>;
}

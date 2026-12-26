---
paths:
  - "components/site/play/**"
  - "lib/darkroom/**"
  - "lib/play/**"
---

# The Play window: Artboard and Darkroom

- **Excalidraw** (`@excalidraw/excalidraw`, pinned exact, 0.18.1) is the Play window's Artboard (`components/site/play/Artboard.tsx`), a lazy chunk (~400 KB gz) loaded only when that tab opens. Its fonts are self-hosted: the `postinstall` script copies `node_modules/@excalidraw/excalidraw/dist/prod/fonts` to `public/excalidraw/fonts` (gitignored) and `Artboard.tsx` sets `window.EXCALIDRAW_ASSET_PATH = "/excalidraw/"`. Excalidraw also appends an esm.sh fallback to every font source and Chrome reports each blocked one as a CSP violation, so `Artboard.tsx` drops that source from `FontFace` instead of allow-listing esm.sh. Its keys (T, /, ?, Esc, letters) belong to the board: global shortcuts skip targets inside `.excalidraw`. Drawings live in `localStorage[rithvik-artboard]`.

- **Darkroom** (Play toy, `components/site/play/Darkroom.tsx` + `darkroom.css`, effects in `lib/darkroom/`): a constellation of 29 original canvas-2D image effects (print / pixel / line / glitch / camera) applied to the portrait or the visitor's own file (never uploaded). Effects are pure `Frame -> Frame` functions (`fx-*.ts`, one `Effect` each with 1-3 params, tags, a description); `engine.ts` runs a stack with an LRU of per-prefix results; `client.ts` runs it in a module worker (`worker.ts`; main-thread fallback), one job in flight, newest edit wins; animated effects (`animated: true`: VHS, Matrix Rain, Glitch, Noise Field, Night Vision) tick at ~15fps only while visible and are a still under `html.lite`/reduced motion. `layout.ts` places the dots (classical MDS over tag-cosine distance, pulled to family centres, then pushed apart; deterministic) and computes nearest neighbours and search. Add an effect = one object in an `fx-*.ts` array; `npm`-less test: `node --experimental-strip-types --test lib/darkroom/darkroom.test.ts`. `/lab/darkroom` renders the contact sheet of every effect.

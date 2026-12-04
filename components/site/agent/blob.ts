import { BLOB_FS, BLOB_VS, SHEET_COLS, still, type BlobFrame } from "@/lib/voice-blob";
import { VOICES } from "@/lib/voice";

/** The voice UI's one WebGL2 canvas (the stated exception to the page's single shader context, like Corsa's: small,
 *  voice UI only, created on first use and released after IDLE_MS with no blob on screen). Whichever spot shows a live
 *  blob (the voice-mode stage, or the settings card's header) borrows the canvas; the last to attach wins. The same
 *  context renders the picker's thumbnail sheet once per page. Callers fall back to the CSS swatch when this returns null. */

type R = { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; u: Record<string, WebGLUniformLocation | null>; A: Float32Array; B: Float32Array; C: Float32Array };
const IDLE_MS = 15_000;
const SHEET_CELL = 112; // device px per thumbnail
const BANDS = new Float32Array(12);
let r: R | null = null;
let failed = false; // no WebGL2 here: stop trying
let owner: HTMLElement | null = null;
let idleT: ReturnType<typeof setTimeout> | undefined;
let sheet: string | null = null;
let last: { css: number; f: BlobFrame; t: number } | null = null;

/** Creates the canvas, context and program on first use; null when WebGL2 or the shader is unavailable. */
function ensure(): R | null {
  if (r || failed || typeof document === "undefined") return r;
  const canvas = document.createElement("canvas");
  canvas.className = "vb-canvas";
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, alpha: true, powerPreference: "low-power" });
  if (!gl) { failed = true; return null; }
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram()!;
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, BLOB_VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, BLOB_FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.error("[blob] shader:", gl.getProgramInfoLog(pr)); failed = true; return null; }
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle covers the canvas
  const at = gl.getAttribLocation(pr, "a");
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u: R["u"] = {};
  for (const n of ["uRes", "uT", "uN", "uCols", "uCell", "uBlob", "uTop", "uA", "uB", "uC", "uBand"]) u[n] = gl.getUniformLocation(pr, n);
  canvas.addEventListener("webglcontextlost", () => { r = null; canvas.remove(); }); // the next use makes a fresh one
  r = { canvas, gl, u, A: new Float32Array(144), B: new Float32Array(144), C: new Float32Array(144) };
  return r;
}

/** Draws `frames` into a grid of square cells of `cell` device px on a canvas of w×h device px; `zoom` is the blob's
 *  framing (1: the cell leaves room for the biggest bulges; higher fills more of it). */
function render(x: R, w: number, h: number, cols: number, cell: number, frames: BlobFrame[], t: number, zoom = 1) {
  const { gl, u, A, B, C, canvas } = x;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  frames.forEach((f, i) => { A.set([f.mat, f.hue, f.seed, f.amp], i * 4); B.set([f.scale, f.lobes, f.calm, f.lift], i * 4); C.set([f.sq, f.clock, f.spike, f.ax], i * 4); });
  gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(u.uRes, w, h); gl.uniform1f(u.uT, t); gl.uniform1i(u.uN, frames.length); gl.uniform1f(u.uCols, cols);
  gl.uniform2f(u.uCell, cell, cell); gl.uniform1f(u.uBlob, cell * zoom); gl.uniform1f(u.uTop, cell / 2);
  gl.uniform4fv(u.uA, A); gl.uniform4fv(u.uB, B); gl.uniform4fv(u.uC, C);
  BANDS.fill(0); if (frames.length === 1 && frames[0].bands) BANDS.set(frames[0].bands.slice(0, 12)); // only a live blob is carved by audio
  gl.uniform1fv(u.uBand, BANDS);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Puts the canvas in `host` (sized by CSS to fill it) and returns it, or null when WebGL2 is unavailable. */
export function attachBlob(host: HTMLElement): HTMLCanvasElement | null {
  const x = ensure();
  if (!x) return null;
  clearTimeout(idleT);
  if (x.canvas.parentElement !== host) host.appendChild(x.canvas);
  owner = host;
  return x.canvas;
}

/** Takes the canvas back from `host` if it still has it; the context goes after IDLE_MS unless someone attaches. */
export function detachBlob(host: HTMLElement) {
  if (owner !== host || !r) return;
  r.canvas.remove();
  owner = null;
  releaseLater();
}

/** Releases the context after IDLE_MS unless a blob is attached by then. */
function releaseLater() {
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (owner || !r) return;
    r.gl.getExtension("WEBGL_lose_context")?.loseContext();
    r = null; last = null;
  }, IDLE_MS);
}

/** Draws one live blob at `css` px (the canvas is sized for the device pixel ratio, capped at 2). */
export function drawBlob(css: number, f: BlobFrame, t: number) {
  if (!r) return;
  const px = Math.round(css * Math.min(2, window.devicePixelRatio || 1));
  render(r, px, px, 1, px, [f], t, 1.2); // room for a speaking blob's bulges, but not much more
  last = { css, f, t };
}

/** Every voice at rest as one PNG sheet (SHEET_COLS per row, VOICES order), made once per page; null without WebGL2.
 *  It borrows the live canvas within a single task and redraws the live blob after, so nothing on screen flickers. */
export function blobSheet(): string | null {
  if (sheet) return sheet;
  const x = ensure();
  if (!x) return null;
  const rows = Math.ceil(VOICES.length / SHEET_COLS);
  render(x, SHEET_COLS * SHEET_CELL, rows * SHEET_CELL, SHEET_COLS, SHEET_CELL, VOICES.map((v) => still(v.id, 1.5)), 1.5, 1.55); // at rest: framed tight
  sheet = x.canvas.toDataURL("image/png");
  if (last) drawBlob(last.css, last.f, last.t);
  else if (!owner) releaseLater(); // nobody is showing a live blob: let the context go in a while
  return sheet;
}

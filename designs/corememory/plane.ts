// Core Memory's pure half: the 16 x 11 plane as data (two ASCII bytes per row, one ferrite core per bit), what a read
// of one byte prints, and where the plane sits in the hero. No DOM, no GL, so node:test can check it (plane.test.ts).

export const COLS = 16, ROWS = 11, BYTES = ROWS * 2;
/** The board's rim around the core grid, in pitches (the shader draws the same frame). */
export const FRAME = 0.8;

/** A text as the plane's bytes: upper-case ASCII, anything unprintable as "?", cut or NUL-padded to 22 bytes. */
export function encode(text: string): Uint8Array {
  const out = new Uint8Array(BYTES);
  const s = text.toUpperCase();
  for (let i = 0; i < Math.min(s.length, BYTES); i++) { const c = s.charCodeAt(i); out[i] = c >= 32 && c < 127 ? c : 63; }
  return out;
}

/** Which byte a core belongs to: two bytes per row, the left one first. */
export const byteOf = (row: number, col: number) => row * 2 + (col >= 8 ? 1 : 0);

/** The bit a core stores (most significant bit on the left of its byte). */
export const bitOf = (codes: Uint8Array, row: number, col: number) => (codes[byteOf(row, col)] >> (7 - (col % 8))) & 1;

/** Flips one core in place and returns the bit it held before. */
export function flip(codes: Uint8Array, row: number, col: number): number {
  const old = bitOf(codes, row, col);
  codes[byteOf(row, col)] ^= 1 << (7 - (col % 8));
  return old;
}

/** One character of the decoded string: the glyph, a space, or a middle dot for anything unprintable. */
export const glyph = (b: number) => (b > 32 && b < 127 ? String.fromCharCode(b) : b === 32 ? " " : "·");

/** A byte as eight binary digits. */
export const bits = (b: number) => (b & 255).toString(2).padStart(8, "0");

/** What the read-out prints for a byte: its bits in two nibbles, its hex and its glyph ("0101 0010 · 0x52 · 'R'"). */
export function word(b: number): string {
  const s = bits(b), name = b === 0 ? "NUL" : b === 32 ? "SP" : b > 32 && b < 127 ? `'${String.fromCharCode(b)}'` : "·";
  return `${s.slice(0, 4)} ${s.slice(4)} · 0x${(b & 255).toString(16).toUpperCase().padStart(2, "0")} · ${name}`;
}

/** A section's address on its ornament: sections sit sixteen words apart, after the hero's plane. */
export const addr = (index: number) => `0x${((index + 1) * 16).toString(16).toUpperCase().padStart(4, "0")}`;

/** The bytes as the shader's `u_mem` (one vec2 per row: left byte, right byte). */
export const memUniform = (codes: Uint8Array): number[] => Array.from(codes);

/** Where the plane is: the top-left of core (0,0)'s cell, the pitch (one cell), and the loupe's radius, in CSS px
 *  of the hero. */
export type Plane = { x: number; y: number; pitch: number; lens: number };
type Rect = { left: number; top: number; right: number; bottom: number };

/** Lays the plane out in the hero. Wide: to the right of the copy, as large as fits, right-aligned, and high enough
 *  that the portrait covers its lower right (the padding byte) rather than its middle. Tall (stacked hero): centred
 *  under the portrait, in the space corememory.css reserves at the hero's foot. */
export function layout(o: { w: number; h: number; head: number; copyRight: number; photo: { cx: number; cy: number; r: number }; figure: Rect; tall: boolean }): Plane {
  const fwP = COLS + FRAME * 2, fhP = ROWS + FRAME * 2; // the board, in pitches
  let pitch: number, fx: number, fy: number;
  if (o.tall) {
    pitch = Math.max(8, Math.min(30, (o.w - 32) / fwP));
    fx = (o.w - fwP * pitch) / 2;
    fy = o.figure.bottom + 28;
  } else {
    // never pushed further right than the portrait's own box, whatever the copy measures (inline editing shows the
    // name as full-width blocks); the read-out sits under the board, hence the room kept at the bottom
    const left = Math.min(o.copyRight + 36, o.figure.left), right = o.w - 24, top = o.head + 20, bottom = o.h - 76;
    pitch = Math.max(8, Math.min(52, (right - left) / fwP, (bottom - top) / fhP));
    fx = right - fwP * pitch;
    fy = Math.min(Math.max(top, o.photo.cy - 0.7 * fhP * pitch), Math.max(top, bottom - fhP * pitch));
  }
  return { x: fx + FRAME * pitch, y: fy + FRAME * pitch, pitch, lens: Math.max(38, Math.min(96, pitch * 2.6)) };
}

/** The board's outer box (what the loupe hovers over and the read-out hangs from). */
export const board = (p: Plane): Rect => ({
  left: p.x - FRAME * p.pitch, top: p.y - FRAME * p.pitch, right: p.x + (COLS + FRAME) * p.pitch, bottom: p.y + (ROWS + FRAME) * p.pitch,
});

/** The core under a point of the hero, or null off the grid. */
export function cellAt(p: Plane, x: number, y: number): { row: number; col: number } | null {
  const col = Math.floor((x - p.x) / p.pitch), row = Math.floor((y - p.y) / p.pitch);
  return col >= 0 && col < COLS && row >= 0 && row < ROWS ? { row, col } : null;
}

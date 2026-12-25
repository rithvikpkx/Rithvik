import type { Frame } from "./frame.ts";

/** The source frames a renderer holds (the live preview, an export, a spare), by key and capped. Least recently used
 *  goes first, and every read counts as a use, so the preview, read by every render, is never the one evicted. (A plain
 *  insertion-order cap evicted it after a few exports, and the preview stopped updating.) */
export class Sources {
  private m = new Map<string, Frame>();
  private cap: number;
  constructor(cap = 3) { this.cap = cap; }

  /** Adds or replaces a frame; over the cap, the least recently used others are dropped. */
  set(key: string, f: Frame) {
    this.m.delete(key); // re-inserting moves it to the most-recent end
    this.m.set(key, f);
    while (this.m.size > this.cap) this.m.delete(this.m.keys().next().value as string);
  }

  /** The frame for `key` (marking it used), or undefined. */
  get(key: string): Frame | undefined {
    const f = this.m.get(key);
    if (f) { this.m.delete(key); this.m.set(key, f); }
    return f;
  }

  /** Frees a frame that is no longer needed (an export's full-size copy). */
  delete(key: string) { this.m.delete(key); }

  get size() { return this.m.size; }
}

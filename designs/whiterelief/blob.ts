// Liquid Reveal, the White Relief portrait's blob, kept pure so it can be tested (blob.test.ts). A metaball of up to
// eleven circles in the photo's own units (0..100 across): a leader that follows the pointer, a six-bead tail that
// lags behind it (a fast stroke stretches the blob into a neck and pinches it into droplets) and a few shed droplets
// that drift and shrink. portrait-fx.tsx draws the circles through a gooey SVG filter, so they read as one liquid.

export type Pt = { x: number; y: number };
export type Drop = Pt & { vx: number; vy: number; r: number; r0: number; life: number };
export type Blob = { lead: Pt & { vx: number; vy: number }; tail: Pt[]; drops: Drop[]; size: number; dropT: number };

export const R0 = 17; // the leader's radius at full size, photo units
export const TAIL = 6;
export const MAX_DROPS = 4;
export const SLOTS = 1 + TAIL + MAX_DROPS;
/** Where the blob comes to rest when the pointer leaves the photo: over the face. */
export const REST: Pt = { x: 52, y: 44 };

/** A blob gathered at one point, `size` 0 (just landed) to 1 (full). */
export function blobAt(x: number, y: number, size = 0): Blob {
  return { lead: { x, y, vx: 0, vy: 0 }, tail: Array.from({ length: TAIL }, () => ({ x, y })), drops: [], size, dropT: 0 };
}

/** Advances the blob by `dt` seconds toward `target` (or REST when the pointer is away). `rnd` jitters shed
 *  droplets. Returns true while anything is still moving. */
export function stepBlob(b: Blob, target: Pt | null, dt: number, rnd: () => number = Math.random): boolean {
  dt = Math.min(dt, 1 / 20);
  const t = target ?? REST;
  const px = b.lead.x, py = b.lead.y, k = 1 - Math.exp(-dt * (target ? 13 : 3.2)); // it drifts home slowly
  b.lead.x += (t.x - b.lead.x) * k; b.lead.y += (t.y - b.lead.y) * k;
  b.lead.vx = (b.lead.x - px) / dt; b.lead.vy = (b.lead.y - py) / dt;
  let prev: Pt = b.lead, spread = 0;
  b.tail.forEach((bead, j) => { // each bead chases the one before it a little more lazily
    const kk = 1 - Math.exp(-dt * (10 - j * 1.1));
    bead.x += (prev.x - bead.x) * kk; bead.y += (prev.y - bead.y) * kk;
    spread = Math.max(spread, Math.hypot(bead.x - b.lead.x, bead.y - b.lead.y));
    prev = bead;
  });
  const sp = Math.hypot(b.lead.vx, b.lead.vy);
  b.dropT -= dt;
  if (sp > R0 * 9 && b.dropT <= 0 && b.drops.length < MAX_DROPS) { // a fast stroke flicks a droplet off the tail
    b.dropT = 0.09;
    const e = b.tail[TAIL - 1], r = R0 * (0.3 + rnd() * 0.16);
    b.drops.push({ x: e.x, y: e.y, vx: -b.lead.vx * 0.12 + (rnd() - 0.5) * R0 * 3, vy: -b.lead.vy * 0.12 + (rnd() - 0.5) * R0 * 3, r, r0: r, life: 0 });
  }
  for (const d of b.drops) {
    d.life += dt; d.x += d.vx * dt; d.y += d.vy * dt;
    d.vx *= 1 - dt * 2.5; d.vy *= 1 - dt * 2.5;
    d.r = d.r0 * Math.max(0, 1 - d.life / 1.1);
  }
  b.drops = b.drops.filter((d) => d.r > 0.4);
  const ds = 1 - b.size;
  b.size += ds * (1 - Math.exp(-dt * 5)); // a landing drop swells to full size
  if (Math.abs(1 - b.size) < 0.002) b.size = 1;
  return Math.hypot(t.x - b.lead.x, t.y - b.lead.y) > 0.05 || spread > 0.05 || b.drops.length > 0 || b.size < 1;
}

/** The circles to draw, [x, y, r] each, always SLOTS long (an unused slot has r = 0). */
export function circles(b: Blob): [number, number, number][] {
  const r0 = R0 * b.size * (2 - b.size); // ease-out growth from a point
  const out: [number, number, number][] = [[b.lead.x, b.lead.y, r0]];
  b.tail.forEach((t, j) => out.push([t.x, t.y, r0 * (0.8 - j * 0.09)]));
  for (let i = 0; i < MAX_DROPS; i++) { const d = b.drops[i]; out.push(d ? [d.x, d.y, d.r] : [0, 0, 0]); }
  return out;
}

/** The designed still: the blob over the face, its tail running down to the left and two droplets trailing off. */
export function stillBlob(): Blob {
  const b = blobAt(REST.x + 2, REST.y - 2, 1);
  b.tail.forEach((t, j) => { t.x = b.lead.x - 3.2 * (j + 1); t.y = b.lead.y + 2.8 * (j + 1); });
  b.drops = [
    { x: b.lead.x - 30, y: b.lead.y + 30, vx: 0, vy: 0, r: R0 * 0.36, r0: R0 * 0.36, life: 0 },
    { x: b.lead.x - 37, y: b.lead.y + 40, vx: 0, vy: 0, r: R0 * 0.22, r0: R0 * 0.22, life: 0 },
  ];
  return b;
}

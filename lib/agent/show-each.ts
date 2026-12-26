/** "Show me all the themes", "go through his projects": the steps of showing several things one by one, each with a line
 *  the page itself says over it, so RAG never fires a row of actions ahead of its own voice. Pure (relative imports only)
 *  so node:test can load it. */
import type { Content } from "../content/types.ts";
import { DESIGN_ABOUT } from "../designs/about.ts";
import { tourLine } from "./tour.ts";

export const SHOW_KINDS = ["looks", "projects", "roles"] as const;
export type ShowKind = (typeof SHOW_KINDS)[number];
export type ShowItem = { id: string; say?: string };
export type ShowStep = { id: string; label: string; line: string };
export const MAX_SHOW = 30;
/** show_each's reply once it runs. */
export const SHOW_STARTED = "Started: the page shows them one by one and says a line over each. Say one short intro sentence only (\"Let's go through them.\"), and add nothing to the steps.";

/** The part of a description worth saying over a look: up to its first colon or full stop. */
const gist = (about = "") => about.split(/[:.;]\s|\.$/)[0];

/** The steps for `items` (all of that kind without them), in order; ids that aren't on the page are left out. With
 *  `current` (the visitor's own look), a walk over looks ends by going back to it. */
export function buildShow(c: Content, what: ShowKind, looks: { id: string; name: string }[], items?: ShowItem[], current?: string): ShowStep[] {
  const all: ShowStep[] = what === "looks" ? looks.map((l) => ({ id: l.id, label: l.name, line: tourLine(l.name, gist(DESIGN_ABOUT[l.id])) }))
    : what === "projects" ? c.projects.map((p) => ({ id: p.slug, label: p.title, line: tourLine(p.title, p.headline) }))
    : c.experience.map((r) => ({ id: r.slug, label: r.org, line: tourLine(`${r.role} at ${r.org}`, r.desc[0]) }));
  const steps = !items?.length ? all.filter((s) => s.id !== current)
    : items.flatMap((it) => { const s = all.find((x) => x.id === it.id); return s ? [{ ...s, line: tourLine(it.say) || s.line }] : []; });
  const own = looks.find((l) => l.id === current);
  return what === "looks" && own && steps.length > 1 ? [...steps, { id: own.id, label: own.name, line: tourLine("And back to the look you had", "Ask for any of them to keep it") }] : steps;
}
/** Rebuilds the items a model or a frame named; null when that isn't a list of them. */
export function parseItems(raw: unknown): ShowItem[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.slice(0, MAX_SHOW).flatMap((x): ShowItem[] => {
    const o = typeof x === "string" ? { id: x } : (x as { id?: unknown; say?: unknown } | null);
    if (typeof o?.id !== "string" || !o.id.trim()) return [];
    const say = "say" in o && typeof o.say === "string" ? o.say.slice(0, 240) : "";
    return [{ id: o.id.trim().toLowerCase(), ...(say ? { say } : {}) }];
  });
}

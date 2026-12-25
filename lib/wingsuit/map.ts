/** Wingsuit's map: every control a visitor could use right now, named by where it is and what it says ("resume.download"),
 *  never by a selector, so moving or restyling one changes nothing. The DOM side (components/site/wingsuit/scan) fills
 *  it; the planner reads it as text. Pure (no "@/" imports) so node:test can load it. */

export type Role = "button" | "link" | "field" | "slider" | "switch" | "tab" | "option";
export type Control = {
  ref: string;
  role: Role;
  label: string;
  /** What it is set to: "on", "off", "selected", "open", "40%", "filled", "empty". A field's own text is never here. */
  state?: string;
  /** Only the visitor may use it (a submit button, a link that leaves the site). */
  theirs?: boolean;
};

const slug = (s: string, max: number) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");

/** Gives each control its name: area, then label; a repeated one gets ~2, ~3 in page order. */
export function nameAll(found: (Omit<Control, "ref"> & { area: string })[]): Control[] {
  const seen = new Map<string, number>();
  return found.map(({ area, ...c }) => {
    const base = `${slug(area, 24) || "page"}.${slug(c.label, 36) || c.role}`, n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...c, ref: n > 1 ? `${base}~${n}` : base };
  });
}

/** One line per control, for the planner: `resume.download link "Download"`. Quotes and line breaks can't escape it. */
export const mapText = (cs: Control[], max = 160): string =>
  cs.slice(0, max).map((c) => `${c.ref} ${c.role}${c.state ? ` [${c.state}]` : ""}${c.theirs ? " (visitor only)" : ""} "${c.label.replace(/["\n\r]/g, "'").slice(0, 60)}"`).join("\n");

/** How much of one thing on screen the visitor can really see. */
export type Seen = { name: string; share: number };
/** The scene in a sentence, front to back: "In front: resume. Partly covered: project (30% visible). Covered: chat." */
export function sceneText(windows: Seen[]): string {
  if (!windows.length) return "No windows are open.";
  const pct = (w: Seen) => Math.round(w.share * 100), of = (f: (w: Seen) => boolean, s: (w: Seen) => string) => windows.filter(f).map(s).join(", ");
  const full = of((w) => w.share >= 0.8, (w) => w.name), part = of((w) => w.share < 0.8 && w.share >= 0.1, (w) => `${w.name} (${pct(w)}% visible)`), none = of((w) => w.share < 0.1, (w) => w.name);
  return [full && `Fully visible: ${full}.`, part && `Partly covered: ${part}.`, none && `Covered, the visitor can't see it: ${none}.`].filter(Boolean).join(" ");
}

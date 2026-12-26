/** The ideas list's shape and what may be saved. Pure, no "@/" imports, so the page, scripts/ideas.mts and node:test share it. */
export const STATUSES = [{ id: "idea", name: "Idea" }, { id: "building", name: "Building" }, { id: "done", name: "Done" }] as const;
export type Status = (typeof STATUSES)[number]["id"];
export type Idea = { id: number; area: string; title: string; notes: string; status: Status; pos: number; updated_at: string };
export type Area = { name: string; note: string; pos: number };
export type IdeaPatch = Partial<Pick<Idea, "area" | "title" | "notes" | "status">>;

const LIMITS = { title: 300, area: 60, notes: 20_000 } as const;
/** The fields of a change that may be saved, tidied, or why it can't be. Unknown fields are dropped. */
export function cleanIdea(p: Record<string, unknown>): { patch: IdeaPatch } | { error: string } {
  const patch: IdeaPatch = {};
  for (const k of ["title", "area", "notes"] as const) {
    if (p[k] === undefined) continue;
    const v = String(p[k]).replace(/\r\n/g, "\n").trim(), one = k === "notes" ? v : v.replace(/\s+/g, " ");
    if (!one && k !== "notes") return { error: k === "title" ? "Write the idea first." : "Give the group a name." };
    if (one.length > LIMITS[k]) return { error: k === "title" ? "That is long for a title. Put the detail in the notes." : `The ${k === "area" ? "group's name" : "notes"} can be ${LIMITS[k].toLocaleString("en-US")} characters at most.` };
    patch[k] = one;
  }
  if (p.status !== undefined) {
    const s = STATUSES.find((x) => x.id === p.status);
    if (!s) return { error: "An idea is an idea, being built, or done." };
    patch.status = s.id;
  }
  return { patch };
}

/** The groups to show, in order, each with its ideas: what is being built first, done ones last. An empty group shows
 *  only while it has a note and nothing is being filtered. */
export function grouped(areas: Area[], ideas: Idea[], keep: (i: Idea) => boolean = () => true, filtered = false): { area: Area; ideas: Idea[] }[] {
  const rank = { building: 0, idea: 1, done: 2 };
  return areas.map((area) => ({ area, ideas: ideas.filter((i) => i.area === area.name && keep(i)).sort((a, b) => rank[a.status] - rank[b.status] || a.pos - b.pos || a.id - b.id) }))
    .filter((g) => g.ideas.length || (g.area.note && !filtered));
}

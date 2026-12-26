// Reads and writes the owner's private ideas (/admin/ideas) from this computer. They live in the database only: this repo
// is public, so never commit them. `npm run ideas -- <command>`:
//
//   list [--all] [--area X]                open ideas (--all: done ones too)
//   get <id>                               one idea with its notes
//   add "title" [--area X] [--notes "…"]   a new idea ("--notes -" reads them from stdin); the area defaults to Features
//   edit <id> [--title …] [--area …] [--notes …] [--status idea|building|done]
//   rm <id>                                delete (the last text is kept)
//   restore <id>                           bring a deleted idea back
//
// Env: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (.env.local).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { cleanIdea, grouped, type Area, type Idea } from "../lib/ideas.ts";

const text = { type: "string" } as const;
const { values: opt, positionals: [cmd, arg] } = parseArgs({ allowPositionals: true, options: { title: text, area: text, notes: text, status: text, all: { type: "boolean" } } });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const fail = (m: string): never => { console.error(m); process.exit(1); };
if (!url || !key) fail("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (.env.local).");
const db = createClient(url!, key!, { auth: { persistSession: false } });
/** A query's rows, or the reason it failed. */
const must = <T,>(r: { data: T; error: { message: string } | null }): NonNullable<T> => (r.error ? fail(r.error.message) : r.data) as NonNullable<T>;
const id = () => { const n = Number(arg?.replace(/^#/, "")); return Number.isSafeInteger(n) && n > 0 ? n : fail("Which idea? Give its number."); };
const say = (what: string, i: { id: number; title: string }) => console.log(`${what} #${i.id}: ${i.title}\nhttps://rithvik.ai/admin/ideas#idea-${i.id}`);

/** The change on the command line, checked by the same rules as the website. */
function change(extra: Record<string, unknown> = {}) {
  const c = cleanIdea({ title: opt.title, area: opt.area, status: opt.status, notes: opt.notes === "-" ? readFileSync(0, "utf8") : opt.notes, ...extra });
  return "error" in c ? fail(c.error) : c.patch;
}
/** Where a new arrival goes in a group: last. Creates the group if needed. */
async function lastIn(area: string): Promise<number> {
  const areas = must(await db.from("idea_areas").select("name, pos"));
  if (!areas.some((a) => a.name === area)) must(await db.from("idea_areas").insert({ name: area, pos: Math.max(0, ...areas.map((a) => a.pos as number)) + 1 }).select("name"));
  const last = must(await db.from("ideas").select("pos").eq("area", area).order("pos", { ascending: false }).limit(1));
  return last.length ? (last[0].pos as number) + 1 : 0;
}

if (cmd === "list") {
  const areas = must(await db.from("idea_areas").select("name, note, pos").order("pos")) as Area[], ideas = must(await db.from("ideas").select("*")) as Idea[];
  for (const g of grouped(areas, ideas, (i) => (opt.all || i.status !== "done") && (!opt.area || i.area === opt.area), true)) {
    console.log(`\n${g.area.name}`);
    for (const i of g.ideas) console.log(`  #${String(i.id).padEnd(4)} ${i.status === "idea" ? "" : `[${i.status}] `}${i.title}${i.notes ? " +" : ""}`);
  }
} else if (cmd === "get") {
  const i = (must(await db.from("ideas").select("*").eq("id", id()).maybeSingle()) as Idea | null) ?? fail("No such idea.");
  console.log(`#${i.id} ${i.title}\n${i.area} · ${i.status}${i.notes ? `\n\n${i.notes}` : ""}`);
} else if (cmd === "add") {
  const p = change({ title: arg ?? "", area: opt.area ?? "Features" });
  say("Added", must(await db.from("ideas").insert({ ...p, pos: await lastIn(p.area!) }).select("id, title"))[0] as Idea);
} else if (cmd === "edit") {
  const n = id(), p = change();
  if (!Object.keys(p).length) fail("Say what to change: --title, --area, --notes or --status.");
  const now = must(await db.from("ideas").select("area").eq("id", n).maybeSingle()) ?? fail("No such idea.");
  say("Saved", must(await db.from("ideas").update({ ...p, ...(p.area && p.area !== now.area && { pos: await lastIn(p.area) }) }).eq("id", n).select("id, title"))[0] as Idea);
} else if (cmd === "rm") say("Deleted", (must(await db.from("ideas").delete().eq("id", id()).select("id, title"))[0] as Idea | undefined) ?? fail("No such idea."));
else if (cmd === "restore") {
  const n = id(), v = must(await db.from("idea_versions").select("area, title, notes, status, pos").eq("idea_id", n).order("id", { ascending: false }).limit(1).maybeSingle()) ?? fail("There is nothing to bring back.");
  await lastIn(v.area);
  say("Back", must(await db.from("ideas").insert({ id: n, ...v }).select("id, title"))[0] as Idea);
} else fail('Commands: list, get <id>, add "title", edit <id>, rm <id>, restore <id>');

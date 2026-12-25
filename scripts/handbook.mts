// Reads and writes the private handbook (/admin/handbook) from this computer. The text lives in the database only: this
// repo is public, so never commit a document. `npm run handbook -- <command>`:
//
//   list                                   every document
//   get <id>                               one document as Markdown ("# Title", then the text)
//   put <file.md|-> [--id x] [--covers "one line"] [--pos n]   create or replace (same id = replace; the old text is kept)
//   rm <id>                                delete (the last text is kept)
//   versions <id>                          earlier versions
//   restore <version>                      make an earlier version current, or bring back a deleted document
//
// Env: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (.env.local).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { DOC_ID, RESERVED, slug } from "../lib/handbook.ts";

const { values: opt, positionals: [cmd, arg] } = parseArgs({ allowPositionals: true, options: { id: { type: "string" }, covers: { type: "string" }, pos: { type: "string" } } });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const fail = (m: string): never => { console.error(m); process.exit(1); };
if (!url || !key) fail("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (.env.local).");
const db = createClient(url!, key!, { auth: { persistSession: false } });
/** A query's rows, or the reason it failed. */
const must = <T,>(r: { data: T; error: { message: string } | null }): NonNullable<T> => (r.error ? fail(r.error.message) : r.data) as NonNullable<T>;
const need = (what: string) => arg ?? fail(`Which ${what}?`);

/** Creates or replaces a document. On a replace, whatever is not given stays as it was. */
async function put(id: string, title: string, body: string, covers?: string, pos?: number) {
  if (!DOC_ID.test(id) || RESERVED.includes(id)) fail(`"${id}" can't be a document's id: use lower-case words joined by hyphens.`);
  const rows = must(await db.from("handbook_docs").select("id, pos"));
  if (rows.some((r) => r.id === id)) must(await db.from("handbook_docs").update({ title, body, ...(covers !== undefined && { covers }), ...(pos !== undefined && { pos }) }).eq("id", id).select("id"));
  else must(await db.from("handbook_docs").insert({ id, title, body, covers: covers ?? "", pos: pos ?? Math.max(0, ...rows.map((r) => r.pos as number)) + 1 }).select("id"));
  console.log(`Saved: https://rithvik.ai/admin/handbook/${id}`);
}

if (cmd === "list") for (const d of must(await db.from("handbook_docs").select("id, title, covers, pos, updated_at").order("pos").order("id"))) console.log(`${String(d.pos).padStart(2)}  ${d.id.padEnd(26)} ${d.title}${d.covers ? `  (${d.covers})` : ""}`);
else if (cmd === "get") { const d = must(await db.from("handbook_docs").select("title, body").eq("id", need("document")).maybeSingle()) ?? fail("No such document."); process.stdout.write(`# ${d.title}\n\n${d.body}\n`); }
else if (cmd === "put") {
  const file = need("file"), m = /^\s*# (.+)\n([\s\S]*)$/.exec(readFileSync(file === "-" ? 0 : file, "utf8").replace(/\r\n/g, "\n")) ?? fail('Start the file with "# Title".');
  const title = m[1].trim(), pos = opt.pos === undefined ? undefined : Number(opt.pos);
  if (pos !== undefined && !Number.isInteger(pos)) fail("--pos is a whole number.");
  await put(opt.id ?? slug(title.split(":")[0]), title, m[2].trim(), opt.covers, pos);
} else if (cmd === "rm") console.log(must(await db.from("handbook_docs").delete().eq("id", need("document")).select("id")).length ? "Deleted. `versions` still lists its text." : fail("No such document."));
else if (cmd === "versions") for (const v of must(await db.from("handbook_versions").select("id, title, body, replaced_at").eq("doc_id", need("document")).order("id", { ascending: false }))) console.log(`${v.id}  replaced ${v.replaced_at.slice(0, 16)}  ${v.title}  (${v.body.length} characters)`);
else if (cmd === "restore") { const v = must(await db.from("handbook_versions").select("doc_id, title, covers, body").eq("id", Number(need("version"))).maybeSingle()) ?? fail("No such version."); await put(v.doc_id, v.title, v.body, v.covers); }
else fail("Commands: list, get <id>, put <file.md|->, rm <id>, versions <id>, restore <version>");

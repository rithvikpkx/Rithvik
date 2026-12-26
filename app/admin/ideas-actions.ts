"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "./auth-helper";
import { cleanIdea } from "@/lib/ideas";
import { adminClient } from "@/lib/supabase-server";

type Result = { error?: string };
const SORRY = "Could not save. Try again.";
/** Logs what went wrong and answers in plain words. */
const failed = (what: string, e: { message: string }): Result => { console.error(`[ideas] ${what} failed:`, e.message); return { error: SORRY }; };
const done = (): Result => { revalidatePath("/admin/ideas"); return {}; };
const isId = (id: unknown): id is number => Number.isSafeInteger(id) && (id as number) > 0;

/** Makes sure a group exists, adding a new one at the end. */
async function ensureArea(name: string) {
  const db = adminClient(), { data, error } = await db.from("idea_areas").select("name, pos");
  if (error) return error;
  if (data.some((a) => a.name === name)) return null;
  return (await db.from("idea_areas").insert({ name, pos: Math.max(0, ...data.map((a) => a.pos as number)) + 1 })).error;
}
/** The place after (or, for `first`, before) everything in a group. */
async function place(area: string, first = false): Promise<number> {
  const { data } = await adminClient().from("ideas").select("pos").eq("area", area).order("pos", { ascending: first }).limit(1);
  return data?.length ? (data[0].pos as number) + (first ? -1 : 1) : 0;
}

/** Adds an idea to the end of a group, creating the group if it is new. */
export async function addIdea(input: { title: string; area: string; notes?: string }): Promise<Result> {
  await requireAuth();
  const c = cleanIdea({ title: input.title ?? "", area: input.area ?? "", notes: input.notes ?? "" });
  if ("error" in c) return c;
  const area = c.patch.area!, e = await ensureArea(area);
  if (e) return failed("add", e);
  const { error } = await adminClient().from("ideas").insert({ ...c.patch, pos: await place(area) });
  return error ? failed("add", error) : done();
}

/** Changes an idea's text, group or status; only the fields given. `top` moves it to the start of its group. */
export async function saveIdea(id: number, input: { title?: string; area?: string; notes?: string; status?: string; top?: boolean }): Promise<Result> {
  await requireAuth();
  const c = cleanIdea({ ...input });
  if (!isId(id)) return { error: "No such idea." };
  if ("error" in c) return c;
  const db = adminClient(), cur = await db.from("ideas").select("area").eq("id", id).maybeSingle();
  if (cur.error) return failed("save", cur.error);
  if (!cur.data) return { error: "This idea was deleted." };
  const area = c.patch.area ?? (cur.data.area as string), moved = area !== cur.data.area;
  if (moved) { const e = await ensureArea(area); if (e) return failed("save", e); }
  const { error } = await db.from("ideas").update({ ...c.patch, ...((moved || input.top) && { pos: await place(area, input.top) }) }).eq("id", id);
  return error ? failed("save", error) : done();
}

/** Deletes an idea. The database keeps its last text, which is what undoDelete brings back. */
export async function deleteIdea(id: number): Promise<Result> {
  await requireAuth();
  if (!isId(id)) return { error: "No such idea." };
  const { error } = await adminClient().from("ideas").delete().eq("id", id);
  return error ? failed("delete", error) : done();
}

/** Brings a deleted idea back as it was, under the same number. */
export async function undoDelete(id: number): Promise<Result> {
  await requireAuth();
  if (!isId(id)) return { error: "No such idea." };
  const db = adminClient(), { data: v, error } = await db.from("idea_versions").select("area, title, notes, status, pos").eq("idea_id", id).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error || !v) return error ? failed("undo", error) : { error: "There is nothing to bring back." };
  const e = (await ensureArea(v.area as string)) ?? (await db.from("ideas").insert({ id, ...v })).error;
  return e ? failed("undo", e) : done();
}

/** Renames a group (its ideas follow) and saves the note under its heading. */
export async function saveArea(name: string, input: { name: string; note: string }): Promise<Result> {
  await requireAuth();
  const c = cleanIdea({ area: input.name ?? "" }), note = String(input.note ?? "").trim();
  if ("error" in c) return c;
  if (note.length > 4000) return { error: "That note is too long." };
  const { data, error } = await adminClient().from("idea_areas").update({ name: c.patch.area, note }).eq("name", String(name)).select("name");
  if (error) return error.code === "23505" ? { error: "There is already a group with that name." } : failed("group", error);
  return data.length ? done() : { error: "That group is gone. Reload the page." };
}

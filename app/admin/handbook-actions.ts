"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "./auth-helper";
import { DOC_ID, RESERVED, questions, slug } from "@/lib/handbook";
import { readDocs } from "@/lib/handbook-db";
import { GRADE_SYSTEM, MAX_QUESTIONS, gradeInput, pickInterviewer, readScore, tally, type Score } from "@/lib/handbook-interview";
import { CHAT_MODEL, complete } from "@/lib/openai";
import { adminClient } from "@/lib/supabase-server";

/** Creates a document (no `id`) or saves one. The database keeps what it replaces. Returns the document's address. */
export async function saveDoc(input: { id?: string; title: string; covers: string; body: string }): Promise<{ id?: string; error?: string }> {
  await requireAuth();
  const title = String(input.title ?? "").trim(), covers = String(input.covers ?? "").trim(), body = String(input.body ?? "").trim();
  if (!title) return { error: "Give it a title first." };
  if (title.length > 160 || covers.length > 400 || body.length > 200_000) return { error: "That is too long to save." };
  const db = adminClient();
  if (input.id) {
    const { data, error } = await db.from("handbook_docs").update({ title, covers, body }).eq("id", input.id).select("id").maybeSingle();
    if (error || !data) { if (error) console.error("[handbook] save failed:", error.message); return { error: error ? "Could not save. Your draft is still here." : "This document was deleted. Copy your text into a new one." }; }
    revalidatePath("/admin/handbook", "layout");
    return { id: input.id };
  }
  const { data: rows, error } = await db.from("handbook_docs").select("id, pos");
  if (error) { console.error("[handbook] create failed:", error.message); return { error: "Could not save. Your draft is still here." }; }
  const base = slug(title).slice(0, 50).replace(/-$/, "") || "document", taken = new Set([...RESERVED, ...rows.map((r) => r.id as string)]);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  const ins = await db.from("handbook_docs").insert({ id, title, covers, body, pos: Math.max(0, ...rows.map((r) => r.pos as number)) + 1 });
  if (ins.error) { console.error("[handbook] create failed:", ins.error.message); return { error: "Could not save. Your draft is still here." }; }
  revalidatePath("/admin/handbook", "layout");
  return { id };
}

/** Deletes a document. Its last text stays in handbook_versions (`npm run handbook -- restore`). */
export async function deleteDoc(id: string): Promise<{ error?: string }> {
  await requireAuth();
  if (!DOC_ID.test(id)) return { error: "No such document." };
  const { error } = await adminClient().from("handbook_docs").delete().eq("id", id);
  if (error) { console.error("[handbook] delete failed:", error.message); return { error: "Could not delete it." }; }
  revalidatePath("/admin/handbook", "layout");
  return {};
}

/** Scores a finished interview against the handbook's own answers and keeps the result (never the transcript). */
export async function scoreInterview(input: { scope: string; who: string; seconds: number; keys: string[]; transcript: string }): Promise<{ score?: Score; error?: string }> {
  await requireAuth();
  const keys = Array.isArray(input.keys) ? input.keys.slice(0, MAX_QUESTIONS) : [], bank = questions(await readDocs());
  const list = keys.flatMap((k) => bank.find((q) => q.key === k) ?? []);
  if (!list.length || typeof input.transcript !== "string" || !input.transcript.trim()) return { error: "There is nothing to score." };
  let score: Score | null = null;
  try {
    const r = await complete({ model: CHAT_MODEL, maxTokens: 4000, reasoningEffort: "low", json: true, feature: "interview-score", messages: [{ role: "system", content: GRADE_SYSTEM }, { role: "user", content: gradeInput(list, input.transcript) }] });
    score = readScore(r.content, list);
  } catch (e) { console.error("[handbook] scoring failed:", e instanceof Error ? e.message : e); }
  if (!score) return { error: "Scoring failed. The transcript is still here, so try again." };
  if (score.items.length) {
    const { made, total } = tally(score);
    const { error } = await adminClient().from("handbook_interviews").insert({ scope: String(input.scope).slice(0, 160), interviewer: pickInterviewer(input.who).name, seconds: Math.max(0, Math.min(3600, Math.round(Number(input.seconds) || 0))), made, total, score });
    if (error) console.error("[handbook] score not kept:", error.message);
    revalidatePath("/admin/handbook/interview");
  }
  return { score };
}

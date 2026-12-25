import "server-only";
import { adminClient } from "@/lib/supabase-server";
import { readDoc, type Doc, type HandbookRow } from "@/lib/handbook";
import type { Score } from "@/lib/handbook-interview";

/* The handbook's reads, through the service role (the tables have no policies). Callers check for the owner first. */

const COLS = "id, title, covers, body, pos, updated_at";
/** Unwraps a query's result; a failed read is an error page, never an empty handbook. */
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`Handbook: ${r.error.message}`);
  return r.data;
}

/** Every document in reading order. */
export async function listDocs(): Promise<HandbookRow[]> {
  return must(await adminClient().from("handbook_docs").select(COLS).order("pos").order("id")) as HandbookRow[];
}
export const readDocs = async (): Promise<Doc[]> => (await listDocs()).map(readDoc);
/** One document, or null. */
export async function getDoc(id: string): Promise<HandbookRow | null> {
  return must(await adminClient().from("handbook_docs").select(COLS).eq("id", id).maybeSingle()) as HandbookRow | null;
}

export type Version = { id: number; title: string; covers: string; body: string; replaced_at: string };
/** A document's earlier versions, newest first. */
export async function listVersions(id: string): Promise<Version[]> {
  return must(await adminClient().from("handbook_versions").select("id, title, covers, body, replaced_at").eq("doc_id", id).order("id", { ascending: false }).limit(20)) as Version[];
}

export type Interview = { id: string; created_at: string; scope: string; interviewer: string; seconds: number; made: number; total: number; score: Score };
/** The latest mock interviews. */
export async function listInterviews(): Promise<Interview[]> {
  return must(await adminClient().from("handbook_interviews").select("id, created_at, scope, interviewer, seconds, made, total, score").order("created_at", { ascending: false }).limit(12)) as Interview[];
}

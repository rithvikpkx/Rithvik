import "server-only";
import type { Area, Idea } from "@/lib/ideas";
import { adminClient } from "@/lib/supabase-server";

/** Every group and idea, through the service role (the tables have no policies): check for the owner first. A failed
 *  read is an error page, never an empty list. */
export async function readIdeas(): Promise<{ areas: Area[]; ideas: Idea[] }> {
  const db = adminClient();
  const [a, i] = await Promise.all([
    db.from("idea_areas").select("name, note, pos").order("pos").order("name"),
    db.from("ideas").select("id, area, title, notes, status, pos, updated_at").order("pos").order("id"),
  ]);
  const error = a.error ?? i.error;
  if (error) throw new Error(`Ideas: ${error.message}`);
  return { areas: a.data as Area[], ideas: i.data as Idea[] };
}

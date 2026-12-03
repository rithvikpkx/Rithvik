"use server";
import { revalidatePath, updateTag } from "next/cache";
import { CONTENT_TAG } from "@/lib/content";
import { adminClient } from "@/lib/supabase-server";
import {
  embedPrimary, deletePrimary,
  buildProjectText, buildExperienceText, buildEducationText, buildSiteContentText,
} from "@/lib/embeddings";
import { requireAuth } from "./auth-helper";
import type { GlobeMarker, GlobeMarkerKind, Project, Experience } from "@/lib/types";
import { TEMPERATURE_KEY, TEMP_DEFAULT, clampTemperature, skipEmbedding } from "@/lib/rag-settings";
import { OPENAI_BALANCE_KEY } from "@/lib/usage/billing";

type PublishableRow = { id: string; published: boolean };

/** Embed-or-delete per the row's published flag. Mirrors the published=true
 *  filter that backfillPrimaryEmbeddings applies, so a single row never
 *  ends up RAG-visible from one path and hidden from the other. */
async function syncPrimary(
  source_table: "projects" | "experience" | "education",
  row: PublishableRow,
  buildContent: () => string,
  metadata: Record<string, unknown>,
): Promise<void> {
  if (row.published) {
    await embedPrimary(source_table, row.id, buildContent(), metadata);
  } else {
    await deletePrimary(source_table, row.id);
  }
}

/**
 * Wraps an embedding call so it never throws into the caller. The DB write
 * has already succeeded by the time we call this; if embedding fails we log
 * and continue — the user's content is safe, RAG just won't see the latest
 * version of this row until backfillPrimaryEmbeddings runs.
 */
async function safeEmbed(label: string, fn: () => Promise<void>): Promise<void> {
  try { await fn(); }
  catch (e) {
    // The row is persisted; embedding is best-effort. Warn (don't error)
    // so OpenAI 429s and similar transient failures don't flood Vercel's
    // error stream with non-actionable noise. Recovery: run
    // backfillPrimaryEmbeddings from the SecondaryContextPanel UI.
    console.warn(`[rag] ${label} embed skipped:`, e instanceof Error ? e.message : e);
  }
}

function revalidate() {
  revalidatePath("/");
  updateTag(CONTENT_TAG); // v7 pages read cached getContent(); expire it so the editor sees the save
}

export interface ProjectInput {
  slug: string;
  title: string;
  badge: string;
  description: string;
  tags: string[];
  links: Record<string, string>;
  image_url: string | null;
  featured: boolean;
  published: boolean;
  sort_order: number;
  // v7 columns (optional: only the v7 edit window sets them)
  headline?: string; kind?: string; icon?: string; ctx?: string; v7_order?: number;
}

/** Every project row including drafts, for edit mode (public reads filter published). */
export async function listAllProjects() {
  await requireAuth();
  const { data, error } = await adminClient().from("projects").select("*").order("sort_order");
  if (error) throw new Error(error.message);
  return data as Project[];
}

export async function createProject(data: ProjectInput) {
  await requireAuth();
  const { data: created, error } = await adminClient()
    .from("projects")
    .insert(data)
    .select()
    .single();
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`project ${created.id}`, () =>
    syncPrimary("projects", created, () => buildProjectText(created),
                { slug: created.slug, title: created.title }));
  return created;
}

export async function updateProject(id: string, data: Partial<ProjectInput>) {
  await requireAuth();
  const { data: updated, error } = await adminClient()
    .from("projects").update(data).eq("id", id).select().single();
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`project ${id}`, () =>
    syncPrimary("projects", updated, () => buildProjectText(updated),
                { slug: updated.slug, title: updated.title }));
}

export async function deleteProject(id: string) {
  await requireAuth();
  const { error } = await adminClient().from("projects").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`project ${id} delete`, () => deletePrimary("projects", id));
}

export interface ExperienceInput {
  slug: string;
  org: string;
  org_url: string | null;
  role: string;
  type: string;
  date_range: string;
  start_date: string | null;
  end_date: string | null;
  description: string;
  tags: string[];
  location: string | null;
  featured: boolean;
  published: boolean;
  sort_order: number;
  period?: string; // v7 short date ("2026 – now")
}

/** Every experience row including drafts, for edit mode (public reads filter published). */
export async function listAllExperience() {
  await requireAuth();
  const { data, error } = await adminClient().from("experience").select("*").order("sort_order");
  if (error) throw new Error(error.message);
  return data as Experience[];
}

export async function createExperience(data: ExperienceInput) {
  await requireAuth();
  const { data: created, error } = await adminClient()
    .from("experience")
    .insert(data)
    .select()
    .single();
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`experience ${created.id}`, () =>
    syncPrimary("experience", created, () => buildExperienceText(created),
                { slug: created.slug, org: created.org }));
  return created;
}

export async function updateExperience(id: string, data: Partial<ExperienceInput>) {
  await requireAuth();
  const { data: updated, error } = await adminClient()
    .from("experience").update(data).eq("id", id).select().single();
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`experience ${id}`, () =>
    syncPrimary("experience", updated, () => buildExperienceText(updated),
                { slug: updated.slug, org: updated.org }));
}

export async function deleteExperience(id: string) {
  await requireAuth();
  const { error } = await adminClient().from("experience").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`experience ${id} delete`, () => deletePrimary("experience", id));
}

/** Upsert a single key/value pair into the site_content table. */
export async function upsertSiteContent(key: string, value: string) {
  await requireAuth();
  const { error } = await adminClient()
    .from("site_content")
    .upsert({ key, value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  revalidate();
  if (skipEmbedding(key)) return; // settings and legacy pre-v7 keys never enter retrieval
  await safeEmbed(`site_content ${key}`, async () =>
    embedPrimary("site_content", key, await buildSiteContentText(key, value), { key }));
}

export interface EducationInput {
  school: string;
  school_url: string | null;
  degree: string;
  concentrations: string[];
  logo_path: string | null;
  sort_order: number;
  published: boolean;
}

export async function createEducation(data: EducationInput) {
  await requireAuth();
  const { data: created, error } = await adminClient()
    .from("education").insert(data).select().single();
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`education ${created.id}`, () =>
    syncPrimary("education", created, () => buildEducationText(created),
                { school: created.school }));
}

export async function updateEducation(id: string, data: Partial<EducationInput>) {
  await requireAuth();
  const { data: updated, error } = await adminClient()
    .from("education").update(data).eq("id", id).select().single();
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`education ${id}`, () =>
    syncPrimary("education", updated, () => buildEducationText(updated),
                { school: updated.school }));
}

export async function deleteEducation(id: string) {
  await requireAuth();
  const { error } = await adminClient().from("education").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidate();
  await safeEmbed(`education ${id} delete`, () => deletePrimary("education", id));
}

/**
 * Sets the RAG answer temperature. Deliberately NOT routed through
 * upsertSiteContent: that embeds whatever it writes, which would put
 * "Site content (rag.temperature): 0.9" into primary_embeddings and let the
 * bot retrieve its own settings as context.
 */
export async function updateRagTemperature(value: number): Promise<void> {
  await requireAuth();
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("Temperature must be a number.");
  }
  const clamped = clampTemperature(value);
  const { error } = await adminClient()
    .from("site_content")
    .upsert({ key: TEMPERATURE_KEY, value: String(clamped) }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  revalidate();
}

/** Current temperature for the settings UI. Falls back to the default when the
 *  row is absent or unparseable. */
export async function getRagTemperature(): Promise<number> {
  await requireAuth();
  const { data } = await adminClient()
    .from("site_content")
    .select("value")
    .eq("key", TEMPERATURE_KEY)
    .maybeSingle();
  return data?.value === undefined ? TEMP_DEFAULT : clampTemperature(data.value);
}

const VALID_KINDS: ReadonlySet<GlobeMarkerKind> = new Set(["home", "current", "default"]);

/** Replace the full markers list. Validates each marker (lat/lng range, IANA
 *  timezone, kind enum) then upserts as a JSON array under site_content key
 *  bento.globe_markers. The existing safeEmbed + embedPrimary chain runs the
 *  globe-aware prose builder (see lib/embeddings.ts) so RAG stays in sync. */
export async function updateGlobeMarkers(markers: GlobeMarker[]): Promise<void> {
  await requireAuth();

  for (const m of markers) {
    if (!m.id || typeof m.id !== "string") throw new Error("marker id missing");
    if (!m.city?.trim()) throw new Error(`marker ${m.id}: city required`);
    if (!m.country?.trim()) throw new Error(`marker ${m.id}: country required`);
    if (typeof m.lat !== "number" || m.lat < -90 || m.lat > 90) {
      throw new Error(`marker ${m.id}: lat must be a number in [-90, 90]`);
    }
    if (typeof m.lng !== "number" || m.lng < -180 || m.lng > 180) {
      throw new Error(`marker ${m.id}: lng must be a number in [-180, 180]`);
    }
    if (!VALID_KINDS.has(m.kind)) {
      throw new Error(`marker ${m.id}: invalid kind ${m.kind}`);
    }
    try {
      // Throws RangeError for invalid IANA names. Constructing is free.
      new Intl.DateTimeFormat("en-US", { timeZone: m.timezone });
    } catch {
      throw new Error(`marker ${m.id}: invalid IANA timezone ${m.timezone}`);
    }
  }

  // Reuse the existing upsertSiteContent path — it handles the DB write,
  // revalidate, and (post-Task 5) the globe-aware embed in one shot.
  await upsertSiteContent("bento.globe_markers", JSON.stringify(markers));
}

/** Saves the OpenAI balance the owner reads off the billing page (OpenAI has no balance API). The dashboard subtracts
 *  exact spend since this moment to get what is left. Written directly, never through upsertSiteContent: that would
 *  embed it, and the agent could then quote the owner's balance as a fact. */
export async function setOpenAIBalance(usd: number): Promise<{ error?: string }> {
  await requireAuth();
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd < 0 || usd > 1_000_000) return { error: "Enter a dollar amount." };
  const { error } = await adminClient().from("site_content")
    .upsert({ key: OPENAI_BALANCE_KEY, value: JSON.stringify({ usd: Math.round(usd * 100) / 100, at: Date.now() }) }, { onConflict: "key" });
  if (error) return { error: error.message };
  revalidatePath("/admin");
  return {};
}

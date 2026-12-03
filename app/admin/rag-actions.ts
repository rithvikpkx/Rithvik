"use server";
import { adminClient } from "@/lib/supabase-server";
import {
  buildProjectText, buildExperienceText,
  buildEducationText, buildSiteContentText,
  chunkText, embedTexts,
} from "@/lib/embeddings";
import { extractText, captionImage } from "@/lib/file-extractors";
import { revalidatePath } from "next/cache";
import { requireAuth } from "./auth-helper";
import { skipEmbedding } from "@/lib/rag-settings";

/**
 * Re-embed every primary row. Builds the text for every published record,
 * embeds them in batches (embedTexts, 64/request), upserts on
 * (source_table, source_id), and only THEN deletes rows no longer backed by a
 * record (unpublished, deleted, or `rag.*` settings). Never deletes first, so a
 * failure mid-run leaves the old embeddings serving the bot instead of an
 * empty index. Use:
 *   - After applying the initial schema migration (first-run setup).
 *   - If an inline-edit's embedding silently failed and content is now stale.
 * Returns a small report so the UI can show what happened.
 */
export async function backfillPrimaryEmbeddings(): Promise<{
  projects: number; experience: number; education: number; site_content: number;
  errors: string[];
}> {
  await requireAuth();
  const db = adminClient();
  const errors: string[] = [];
  const counts = { projects: 0, experience: 0, education: 0, site_content: 0 };

  type Item = { table: keyof typeof counts; id: string; content: string; metadata: Record<string, unknown> };
  const items: Item[] = [];
  // Rows whose text failed to build keep their existing embedding (not trimmed).
  const keep = new Set<string>();
  const keyOf = (table: string, id: string) => `${table}:${id}`;

  /** Collects one record, isolating a build failure to that record. */
  async function collect(
    table: Item["table"], id: string, label: string,
    build: () => string | Promise<string>, metadata: Record<string, unknown>,
  ) {
    keep.add(keyOf(table, id));
    try {
      items.push({ table, id, content: await build(), metadata });
    } catch (e) { errors.push(`${table} ${label}: ${e instanceof Error ? e.message : e}`); }
  }

  // A failed read must abort: with an empty list the trim below would wipe the table.
  async function read<T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data ?? [];
  }
  const projects = await read(db.from("projects").select("*").eq("published", true));
  const experience = await read(db.from("experience").select("*").eq("published", true));
  const education = await read(db.from("education").select("*").eq("published", true));
  const site = await read(db.from("site_content").select("*"));

  for (const p of projects) await collect("projects", p.id, p.slug, () => buildProjectText(p), { slug: p.slug, title: p.title });
  for (const e of experience) await collect("experience", e.id, e.slug, () => buildExperienceText(e), { slug: e.slug, org: e.org });
  for (const ed of education) await collect("education", ed.id, ed.school, () => buildEducationText(ed), { school: ed.school });
  for (const row of site) {
    // Settings rows (rag.*) are configuration, not content. Embedding them
    // would let the bot retrieve its own temperature as a fact about Rithvik.
    // Legacy hero.*/bento.* copy is skipped too, so a re-embed also deletes its stale rows (they outranked projects).
    if (skipEmbedding(row.key)) continue;
    // shortcut: v7.* copy still holds {{placeholders}} and JSON blobs the text builder doesn't read
    // well; embed it once Step 3 adds proper builders and the owner fills the placeholders.
    if (row.key.startsWith("v7.")) continue;
    await collect("site_content", row.key, row.key, () => buildSiteContentText(row.key, row.value), { key: row.key });
  }

  if (items.length > 0) {
    let vectors: number[][];
    try {
      vectors = await embedTexts(items.map((i) => i.content));
    } catch (e) {
      // Nothing written yet, so the existing index is untouched.
      return { ...counts, errors: [...errors, `embedding failed: ${e instanceof Error ? e.message : e}`] };
    }
    const now = new Date().toISOString();
    const UPSERT_BATCH = 64; // keeps each request body modest (1536-float vectors)
    for (let start = 0; start < items.length; start += UPSERT_BATCH) {
      const batch = items.slice(start, start + UPSERT_BATCH);
      const { error } = await db.from("primary_embeddings").upsert(
        batch.map((it, j) => ({
          source_table: it.table, source_id: it.id, content: it.content,
          metadata: it.metadata, embedding: vectors[start + j], updated_at: now,
        })),
        { onConflict: "source_table,source_id" },
      );
      if (error) { errors.push(`upsert failed: ${error.message}`); continue; }
      for (const it of batch) counts[it.table]++;
    }
  }

  // Trim rows with no backing record. Keyed on `keep` (not on what upserted)
  // so a transient failure never deletes a row that still has a record.
  try {
    const existing = await read(db.from("primary_embeddings").select("id, source_table, source_id"));
    const stale = existing.filter((r) => !keep.has(keyOf(r.source_table, r.source_id))).map((r) => r.id);
    if (stale.length > 0) {
      const { error } = await db.from("primary_embeddings").delete().in("id", stale);
      if (error) errors.push(`trim failed: ${error.message}`);
    }
  } catch (e) { errors.push(`trim failed: ${e instanceof Error ? e.message : e}`); }

  revalidatePath("/");
  return { ...counts, errors };
}

export interface SecondaryDocRow {
  id: string;
  filename: string;
  mime_type: string;
  byte_size: number;
  uploaded_at: string;
  chunk_count: number;
}

/** Returns every secondary document with its chunk count for the UI list. */
export async function listSecondaryDocuments(): Promise<SecondaryDocRow[]> {
  await requireAuth();
  const db = adminClient();

  const { data: docs, error } = await db
    .from("secondary_documents")
    .select("id, filename, mime_type, byte_size, uploaded_at")
    .order("uploaded_at", { ascending: false });
  if (error) throw new Error(error.message);

  // Count chunks per doc. One extra round-trip but avoids a view.
  const ids = (docs ?? []).map((d) => d.id);
  const countMap = new Map<string, number>();
  if (ids.length) {
    const { data: chunks, error: chunksErr } = await db
      .from("secondary_embeddings")
      .select("document_id")
      .in("document_id", ids)
      .range(0, 99999);
    if (chunksErr) throw new Error(chunksErr.message);
    for (const c of chunks ?? []) {
      countMap.set(c.document_id, (countMap.get(c.document_id) ?? 0) + 1);
    }
  }
  return (docs ?? []).map((d) => ({ ...d, chunk_count: countMap.get(d.id) ?? 0 }));
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_CHUNKS_PER_DOC = 200;
// "<uuid>-<sanitised name>": the shape secondaryUploadUrl mints, so the processing step can only touch such an object
const SECONDARY_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[A-Za-z0-9._-]{1,200}$/;

/** Step 1 of an upload: checks the size and issues a one-time signed URL, so the browser puts the file straight into
 *  the private 'secondary' bucket (a server-action body is capped at 1 MB, Vercel's at 4.5 MB). The path is a fresh
 *  uuid plus the sanitised file name. */
export async function secondaryUploadUrl(input: { filename: string; size: number }): Promise<{ path: string; token: string }> {
  await requireAuth();
  if (!(input.size > 0)) throw new Error("File is empty.");
  if (input.size > MAX_UPLOAD_BYTES) throw new Error(`File exceeds ${MAX_UPLOAD_BYTES / (1024 * 1024)}MB limit.`);
  const path = `${crypto.randomUUID()}-${String(input.filename).slice(0, 200).replace(/[^a-zA-Z0-9._-]/g, "_") || "file"}`;
  const { data, error } = await adminClient().storage.from("secondary").createSignedUploadUrl(path);
  if (error || !data) throw new Error(`Could not start the upload: ${error?.message ?? "no URL"}`);
  return { path, token: data.token };
}

/**
 * Step 2 of an upload: indexes a file the browser already put in the 'secondary' bucket (see secondaryUploadUrl).
 *  1. Download and validate (size, mime supported) the stored object.
 *  2. Insert the secondary_documents row.
 *  3. Extract text (or caption if image), chunk it, embed each chunk.
 *  4. Insert secondary_embeddings rows.
 * Any failure deletes the doc row (the cascade clears embeddings already written) and the Storage object, so a
 * rejected file leaves nothing behind.
 */
export async function processSecondaryUpload(input: { path: string; filename: string; mime: string }): Promise<SecondaryDocRow> {
  await requireAuth();
  if (!SECONDARY_PATH.test(input.path)) throw new Error("Invalid upload.");
  const storagePath = input.path;
  const filename = String(input.filename).slice(0, 200) || storagePath.slice(37);
  const mime = (typeof input.mime === "string" && input.mime.slice(0, 100)) || "application/octet-stream"; // client-claimed, as File.type always was
  const db = adminClient();
  const drop = () => db.storage.from("secondary").remove([storagePath]);

  const { data: blob, error: dlErr } = await db.storage.from("secondary").download(storagePath);
  if (dlErr || !blob) throw new Error("The upload did not finish.");
  // the signed URL does not bound the size, so the stored object is checked here
  if (blob.size === 0 || blob.size > MAX_UPLOAD_BYTES) {
    await drop();
    throw new Error(blob.size ? `File exceeds ${MAX_UPLOAD_BYTES / (1024 * 1024)}MB limit.` : "File is empty.");
  }
  const bytes = Buffer.from(await blob.arrayBuffer());
  const extracted = await extractText(bytes, mime);
  if (extracted.kind === "unsupported") {
    await drop();
    throw new Error(extracted.reason);
  }

  // 2) Insert doc row
  const { data: doc, error: docErr } = await db
    .from("secondary_documents")
    .insert({ filename, mime_type: mime, storage_path: storagePath, byte_size: bytes.length })
    .select("id, filename, mime_type, byte_size, uploaded_at")
    .single();
  if (docErr) {
    await drop();
    throw new Error(`Document insert failed: ${docErr.message}`);
  }

  // 3) Convert to embeddable text
  let chunks: string[] = [];
  try {
    if (extracted.kind === "image") {
      const caption = await captionImage(extracted.bytes, extracted.mime);
      chunks = [caption]; // captions are short — no further splitting
    } else {
      chunks = chunkText(extracted.text);
      if (chunks.length === 0) throw new Error("No extractable text found in file.");
    }

    if (chunks.length > MAX_CHUNKS_PER_DOC) {
      throw new Error(`File produces ${chunks.length} chunks (cap is ${MAX_CHUNKS_PER_DOC}). Split into smaller files.`);
    }

    // 4) Embed all chunks (batched — a 200-chunk file is ~4 round-trips, not
    //    200 serial ones) and insert them in one statement.
    const vectors = await embedTexts(chunks);
    const { error: embErr } = await db.from("secondary_embeddings").insert(
      chunks.map((content, i) => ({
        document_id: doc.id,
        chunk_index: i,
        content,
        metadata: { filename, mime_type: mime },
        embedding: vectors[i],
      })),
    );
    if (embErr) throw new Error(`Embedding insert failed: ${embErr.message}`);
  } catch (e) {
    // Roll back the doc row (cascade deletes any partial embeddings) + storage
    await db.from("secondary_documents").delete().eq("id", doc.id);
    await drop();
    throw e;
  }

  revalidatePath("/");
  return {
    id: doc.id,
    filename: doc.filename,
    mime_type: doc.mime_type,
    byte_size: doc.byte_size,
    uploaded_at: doc.uploaded_at,
    chunk_count: chunks.length,
  };
}

/**
 * Re-chunks and re-embeds every secondary document using the current chunkText
 * splitter, downloading each original file from Storage in place.
 *
 * Failure model, in order of when things can go wrong:
 *  - embedding fails  → nothing has been written yet; old embeddings intact.
 *  - upsert fails     → rows are replaced per-index, so the document still has
 *                       a full set (some new, some old); never empty.
 *  - trim fails       → new chunks are all present, plus a stale tail. Degraded
 *                       retrieval, not data loss. Reported, not thrown.
 * There is deliberately no point at which the document has zero embeddings —
 * the previous delete-then-insert order had exactly that window, and a timeout
 * or failed insert landing inside it made the document unretrievable for good.
 *
 * Returns a report with counts and any per-doc error messages. Callers MUST
 * surface `errors` verbatim, not just its length — partial failures are only
 * ever reported here.
 */
export async function reembedSecondaryDocuments(): Promise<{
  documents: number; chunks: number; errors: string[];
}> {
  await requireAuth();
  const db = adminClient();
  const errors: string[] = [];
  let totalDocuments = 0;
  let totalChunks = 0;

  const { data: docs, error: listErr } = await db
    .from("secondary_documents")
    .select("id, filename, mime_type, storage_path");
  if (listErr) throw new Error(listErr.message);

  for (const doc of docs ?? []) {
    try {
      // Download original bytes from Storage
      const { data: blob, error: dlErr } = await db.storage
        .from("secondary")
        .download(doc.storage_path);
      if (dlErr || !blob) {
        errors.push(`${doc.filename}: download failed – ${dlErr?.message ?? "null blob"}`);
        continue;
      }
      const bytes = Buffer.from(await blob.arrayBuffer());

      // Re-extract text or image caption
      const extracted = await extractText(bytes, doc.mime_type);
      if (extracted.kind === "unsupported") {
        errors.push(`${doc.filename}: ${extracted.reason}`);
        continue;
      }

      // Produce chunks (image → single caption; text → splitter)
      let chunks: string[];
      if (extracted.kind === "image") {
        chunks = [await captionImage(extracted.bytes, extracted.mime)];
      } else {
        chunks = chunkText(extracted.text);
      }
      if (chunks.length === 0) {
        errors.push(`${doc.filename}: no extractable text found`);
        continue;
      }
      if (chunks.length > MAX_CHUNKS_PER_DOC) {
        errors.push(`${doc.filename}: produces ${chunks.length} chunks (cap is ${MAX_CHUNKS_PER_DOC})`);
        continue;
      }

      // Embed every chunk first — if this fails we haven't touched existing
      // embeddings yet. Batched, so a 134-chunk doc is ~3 round-trips not 134.
      const vectors = await embedTexts(chunks);
      const newRows = chunks.map((content, i) => ({
        document_id: doc.id,
        chunk_index: i,
        content,
        metadata: { filename: doc.filename, mime_type: doc.mime_type },
        embedding: vectors[i],
      }));

      // Overwrite in place, THEN drop any leftover tail — never delete first.
      // The old order (delete-all, then insert-all) left a window where the
      // document had zero embeddings; a timeout or a failed insert landing in
      // that window made it permanently unretrievable. Upserting on the
      // (document_id, chunk_index) unique key means every index is replaced
      // atomically per row, so the worst case is a doc that briefly carries new
      // chunks plus a stale tail — degraded, never empty, and self-healing on
      // the next run.
      const { error: upErr } = await db
        .from("secondary_embeddings")
        .upsert(newRows, { onConflict: "document_id,chunk_index" });
      if (upErr) throw new Error(`upsert failed: ${upErr.message}`);

      // Trim indices left over from a longer previous chunking.
      const { error: trimErr } = await db
        .from("secondary_embeddings")
        .delete()
        .eq("document_id", doc.id)
        .gte("chunk_index", chunks.length);
      if (trimErr) {
        // Non-fatal: the new chunks are all in place, there are just extra
        // stale ones past the end. Retrieval still works; flag it for a re-run.
        console.warn(`[rag] trim of stale tail chunks failed for "${doc.filename}"`, trimErr);
        errors.push(`${doc.filename}: re-embedded OK, but stale trailing chunks remain (${trimErr.message})`);
      }

      totalDocuments++;
      totalChunks += chunks.length;
    } catch (e) {
      errors.push(`${doc.filename}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  revalidatePath("/");
  return { documents: totalDocuments, chunks: totalChunks, errors };
}

/** Removes the document, all its embeddings (via FK cascade), and the
 *  underlying Storage object. */
export async function deleteSecondaryDocument(id: string): Promise<void> {
  await requireAuth();
  const db = adminClient();
  const { data: doc, error: getErr } = await db
    .from("secondary_documents")
    .select("storage_path")
    .eq("id", id)
    .single();
  if (getErr) throw new Error(getErr.message);

  const { error: delErr } = await db.from("secondary_documents").delete().eq("id", id);
  if (delErr) throw new Error(delErr.message);

  // Best-effort storage delete — if it fails we've already lost the DB row;
  // the orphaned object is harmless.
  await db.storage.from("secondary").remove([doc.storage_path]);
  revalidatePath("/");
}

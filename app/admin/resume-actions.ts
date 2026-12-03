"use server";
import { adminClient } from "@/lib/supabase-server";
import { extractText } from "@/lib/file-extractors";
import { MAX_PDF_BYTES, pdfProblem } from "@/lib/resume/pure";
import { RESUME_BUCKET, storeResume, syncResume, type SyncResult } from "@/lib/resume/sync";
import { requireAuth } from "./auth-helper";

// Errors come back as data: Next masks the message of anything a server action throws in production.
export type Outcome = SyncResult | { status: "error"; reason: string };

const INCOMING = "incoming/"; // staging prefix for browser uploads; versions live at the bucket root as <id>.pdf
const STAGED = /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/; // only what resumeUploadUrl mints

/** Runs an admin resume operation after the auth check and folds failures into an Outcome. */
async function run(op: () => Promise<SyncResult>): Promise<Outcome> {
  await requireAuth();
  try { return await op(); } catch (e) { return { status: "error", reason: e instanceof Error ? e.message : String(e) }; }
}

/** "Sync now": pulls the Google Doc immediately (skipped while an upload is pinned). */
export async function syncResumeNow(): Promise<Outcome> {
  return run(() => syncResume());
}

/** Step 1 of "Upload PDF": a one-time signed URL for a staging object, so the browser sends the PDF straight to the
 *  private bucket (a server-action body is capped at 1 MB, Vercel's at 4.5 MB). Errors come back as data. */
export async function resumeUploadUrl(size: number): Promise<{ path: string; token: string } | { status: "error"; reason: string }> {
  await requireAuth();
  if (!(size > 0)) return { status: "error", reason: "Upload rejected: empty file" };
  if (size > MAX_PDF_BYTES) return { status: "error", reason: "Upload rejected: larger than 5 MB" };
  const path = `${INCOMING}${crypto.randomUUID()}.pdf`;
  const { data, error } = await adminClient().storage.from(RESUME_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { status: "error", reason: `Could not start the upload: ${error?.message ?? "no URL"}` };
  return { path, token: data.token };
}

/** Step 2: replaces the resume with the staged PDF and pins it, so the daily sync stops overwriting it. The staging
 *  object is always deleted (storeResume keeps its own copy under the version id). */
export async function uploadResume(path: string): Promise<Outcome> {
  return run(async () => {
    if (!STAGED.test(path)) throw new Error("Invalid upload");
    const db = adminClient();
    try {
      const { data: blob, error } = await db.storage.from(RESUME_BUCKET).download(path);
      if (error || !blob) throw new Error("The upload did not finish");
      if (blob.size > MAX_PDF_BYTES) throw new Error("Upload rejected: larger than 5 MB"); // the signed URL does not bound size
      const pdf = Buffer.from(await blob.arrayBuffer());
      // The upload's type is client-claimed, so only size and magic bytes are checked.
      const bad = pdfProblem(pdf);
      if (bad) throw new Error(`Upload rejected: ${bad}`);
      const extracted = await extractText(pdf, "application/pdf").catch(() => null);
      return await storeResume({ pdf, text: extracted?.kind === "text" ? extracted.text : "", source: "upload", pinned: true });
    } finally {
      await db.storage.from(RESUME_BUCKET).remove([path]);
    }
  });
}

/** "Resume syncing": drops the pin and pulls the Google Doc straight away. */
export async function resumeSyncing(): Promise<Outcome> {
  return run(async () => {
    const { error } = await adminClient().from("resume_versions").update({ pinned: false }).eq("is_current", true);
    if (error) throw new Error(error.message);
    return syncResume();
  });
}

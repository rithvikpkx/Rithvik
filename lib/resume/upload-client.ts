import { resumeUploadUrl, uploadResume, type Outcome } from "@/app/admin/resume-actions";
import { uploadToSigned } from "@/lib/storage-upload";
import { RESUME_BUCKET } from "./pure";

/** The resume window's "Upload PDF": the file goes to a staging object through a signed URL, then the server action
 *  validates and pins it by path. A PDF posted as FormData failed over 1 MB (the server-action body limit). Every
 *  failure comes back as an Outcome, like the other resume actions. */
export async function uploadResumeFile(file: File): Promise<Outcome> {
	const slot = await resumeUploadUrl(file.size);
	if ("status" in slot) return slot;
	try {
		await uploadToSigned(RESUME_BUCKET, slot.path, slot.token, file, "application/pdf");
	} catch (e) {
		return { status: "error", reason: e instanceof Error ? e.message : "Upload failed" };
	}
	return uploadResume(slot.path);
}

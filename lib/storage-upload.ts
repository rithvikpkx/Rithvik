/** Browser side of an admin upload: the file goes straight to a private Storage bucket through a one-time signed URL
 *  the server minted, never through a server action. Next caps a server-action body at 1 MB and Vercel any function
 *  body at 4.5 MB, so a resume or RAG document posted as FormData failed before the action ran. */

/** Uploads `file` to `bucket/path` with the signed-upload `token`; throws with Storage's message on failure. */
export async function uploadToSigned(bucket: string, path: string, token: string, file: File, contentType: string): Promise<void> {
	// lazy: visitors never download the Supabase client, and only an editor reaches an upload
	const { supabase } = await import("./supabase-browser");
	const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, file, { contentType });
	if (error) throw new Error(`Upload failed: ${error.message}`);
}

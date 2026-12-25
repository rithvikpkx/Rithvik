"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";
import "@/components/admin/admin.css";
import { Sq } from "@/components/admin/ui";
import { TONE } from "@/lib/pixel";

/** The admin pages' error boundary: a failed read (Supabase down, a query error) shows a short message with a
 *  retry instead of Next's blank "Application error" screen. The digest is shown so it can be found in the logs. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  // these are server-component errors: refresh refetches the page's data, reset re-renders the boundary with it
  const retry = () => startTransition(() => { router.refresh(); reset(); });
  return (
    <div className="dash">
      <main className="main solo">
        <h1 className="state">This page could not load</h1>
        <p className="st"><Sq t={TONE.orange} />Usually a database read that failed or timed out. Try again in a moment.</p>
        <p className="row"><button type="button" className="btn pri" onClick={retry}>Try again</button><a className="btn" href="/admin">Back to the overview</a></p>
        {error.digest && <p className="dim sm">Digest {error.digest}</p>}
      </main>
    </div>
  );
}

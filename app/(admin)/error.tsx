"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";
import "@/components/admin/admin.css";

/** The admin pages' error boundary: a failed read (Supabase down, a query error) shows a short message with a
 *  retry instead of Next's blank "Application error" screen. The digest is shown so it can be found in the logs. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  // these are server-component errors: refresh refetches the page's data, reset re-renders the boundary with it
  const retry = () => startTransition(() => { router.refresh(); reset(); });
  return (
    <div className="dash">
      <main className="d-main">
        <section className="d-hero" aria-label="Error">
          <div className="d-hero-l">
            <p className="d-kicker">admin{error.digest ? ` · ${error.digest}` : ""}</p>
            <h1 className="d-state bad"><i aria-hidden="true" />This page could not load.</h1>
            <p className="d-empty">Usually a database read that failed or timed out. Try again in a moment.</p>
            <p>
              <button type="button" className="d-btn" onClick={retry}>Try again</button>{" "}
              <a className="d-btn" href="/admin">Back to the overview</a>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

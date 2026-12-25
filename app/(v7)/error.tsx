"use client";
import { useEffect } from "react";
import Fallback from "@/components/site/layout/Fallback";

/** The site's error boundary: a render error anywhere under the v7 layout shows this page with a retry and ways back,
 *  instead of Next's blank "Application error". (Errors in the layout itself reach app/global-error.tsx.) */
export default function SiteError({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <Fallback code="Error" title="Something on this page broke."
      body="The rest of the site is fine. Try again, or open the plain one-page version, which has everything without the effects."
      onRetry={retry ?? reset} />
  );
}

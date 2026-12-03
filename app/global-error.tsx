"use client";
import { useEffect } from "react";
import Fallback from "@/components/site/layout/Fallback";

/** Last-resort boundary for an error in a root layout itself (e.g. a provider): it replaces the whole document, so it
 *  brings its own <html> and <body>, and Fallback's inline styles need no stylesheet. */
export default function GlobalError({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <title>Something broke · Rithvik Praveen Kumar</title>
        <Fallback code="Error" title="Something on this page broke."
          body="Try again, or open the plain one-page version, which has everything without the effects."
          onRetry={retry ?? reset} />
      </body>
    </html>
  );
}

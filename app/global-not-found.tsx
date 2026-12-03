import type { Metadata } from "next";
import Fallback from "@/components/site/layout/Fallback";

export const metadata: Metadata = { title: "Not found · Rithvik Praveen Kumar", robots: { index: false } };

/** 404 for a URL no route group matches (e.g. /nope, /robots.php): the same page as the site's own not-found, wrapped
 *  in its own document because no root layout applies here. Fallback is inline-styled, so no stylesheet is needed. */
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body style={{ margin: 0, colorScheme: "light dark" }}>
        <Fallback code="404" title="Nothing lives at this address."
          body="The link may be old or have a typo. Everything is reachable from the homepage." />
      </body>
    </html>
  );
}

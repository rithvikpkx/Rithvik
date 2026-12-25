import type { Metadata } from "next";
import Fallback from "@/components/site/layout/Fallback";

export const metadata: Metadata = { title: "Not found", robots: { index: false } };

/** 404 inside the site, e.g. /work/<old-slug>: a styled page with a way home instead of Next's bare default. */
export default function NotFound() {
  return (
    <Fallback code="404" title="Nothing lives at this address."
      body="The project may have been renamed, or the link has a typo. Everything is reachable from the homepage." />
  );
}

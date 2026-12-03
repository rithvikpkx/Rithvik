import type { Metadata } from "next";

/* Shared SEO bits. Next merges metadata shallowly, so a page that sets its own openGraph or twitter replaces the
 * layout's object entirely: every page builds both from here so the image, site name and type are never dropped. */

export const SITE_URL = "https://rithvik.ai"; // the apex is the serving host (www 307s to it); see CLAUDE.md
export const SITE_NAME = "Rithvik Praveen Kumar";
export const SITE_DESCRIPTION =
  "Software and AI engineer studying CS + Math at Purdue. Brain-computer interfaces, computer vision, and ML small enough for a microcontroller.";
const OG_ALT = "Rithvik Praveen Kumar — CS + Math @ Purdue"; // kept in sync with app/opengraph-image.alt.txt
export const OG_IMAGE = { url: "/opengraph-image.png", width: 1200, height: 630, alt: OG_ALT };

/** The og and twitter cards for a page. `url` is left out unless given: the layout's cards are inherited by every
 *  sub-page, and a shared og:url would attribute each of them to the homepage. */
export function cards(title: string, description: string, url?: string): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    // Declaring openGraph suppresses the opengraph-image file convention, so the image is pointed at by hand.
    openGraph: { type: "website", ...(url ? { url } : {}), siteName: SITE_NAME, title, description, locale: "en_US", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE] },
  };
}

/** Title, description, canonical and matching og/twitter cards for one sub-page. `path` is site-relative
 *  ("/status"); `title` is the bare page title (the layout's template adds the site name to <title>; the cards
 *  get it spelled out, since og:title does not use the template). */
export function pageMeta({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return { title, description, alternates: { canonical: path }, ...cards(`${title} · ${SITE_NAME}`, description, path) };
}

import type { MetadataRoute } from "next";
import { getContent } from "@/lib/content";
import { SITE_URL } from "@/lib/seo";

// Regenerated hourly, so a newly published project's /work page is listed without a redeploy.
export const revalidate = 3600;

/** /sitemap.xml: the public pages plus one /work/<slug> per published project (getContent reads published rows only). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/recruiter`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/buffett`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/status`, changeFrequency: "hourly", priority: 0.2 },
  ];
  // a content read failure must not 500 the sitemap: the fixed pages are still worth listing
  const projects = await getContent().then((c) => c.projects, () => []);
  return [...pages, ...projects.map((p) => ({ url: `${SITE_URL}/work/${encodeURIComponent(p.slug)}`, changeFrequency: "monthly" as const, priority: 0.7 }))];
}

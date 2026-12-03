import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getContent } from "@/lib/content";
import OpenCase from "./OpenCase";
import SitePage from "../SitePage";

type Params = { params: Promise<{ slug: string }> };

/** One static page per project slug. */
export async function caseStaticParams() {
  return (await getContent()).projects.map((p) => ({ slug: p.slug }));
}

/** Per-project SEO: title is the project name, description is its headline. */
export async function caseMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const p = (await getContent()).projects.find((x) => x.slug === slug);
  return p ? { title: p.title, description: p.headline, alternates: { canonical: `/work/${p.slug}` } } : {};
}

/** The /work/[slug] page: 404s on an unknown slug, otherwise the full site with that case sheet open, in the `?theme=`
 *  look when one is given (as on /), so the server renders the same look the boot script switches <html> to. */
export async function CasePage({ params, searchParams }: Params & { searchParams: Promise<{ theme?: string | string[] }> }) {
  const { slug } = await params;
  if (!(await getContent()).projects.some((x) => x.slug === slug)) notFound();
  const { theme } = await searchParams;
  return <SitePage theme={typeof theme === "string" ? theme : null}><OpenCase slug={slug} /></SitePage>;
}

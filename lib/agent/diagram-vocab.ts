/** What the whiteboard may draw about each subject: the vocabulary groundDiagram (diagram.ts) checks labels against,
 *  built only from what is published. A project: its title, headline, kind, ctx, description and tags, plus its linked
 *  repo's README and file names; a role: its role, org, description and tags; the site: SITE_FEATURES, the stack and
 *  SITE_ARCH; RAG itself: its pipeline (shared with X-ray). Server use, but pure (relative imports, the repo reader
 *  injected) so node:test can load it. */
import type { Content } from "../content/types.ts";
import { RAG_PIPELINE, SITE_ARCH, SITE_FEATURES } from "./site-facts.ts";
import { vocabWords } from "./diagram.ts";

/** A subject's display name (for the refusal) and its vocabulary. */
export type SubjectVocab = { name: string; words: ReadonlySet<string> };
/** Reads the README and file list of the owner's repos among `urls` (a project's links); "" when there are none. */
export type RepoReader = (urls: string[]) => Promise<string>;

/** The subjects draw_diagram may take this turn, from the published content: every project and role, the site, RAG. */
export function diagramSubjects(content: Pick<Content, "projects" | "experience">): string[] {
  return [...content.projects.map((p) => `project-${p.slug}`), ...content.experience.map((r) => `experience-${r.slug}`), "site", "rag"];
}

/** The vocabulary of `subject`, or null when it names nothing published. A failed repo read only narrows a project's
 *  vocabulary to its page. */
export async function vocabFor(subject: string, content: Content, readRepos?: RepoReader): Promise<SubjectVocab | null> {
  if (subject === "site") {
    return { name: "this site", words: vocabWords([SITE_FEATURES, ...Object.keys(content.stack), ...Object.values(content.stack).flat(), ...SITE_ARCH]) };
  }
  if (subject === "rag") {
    return { name: "how RAG works", words: vocabWords([...RAG_PIPELINE.nodes.flatMap((n) => [n.label, n.does]), ...RAG_PIPELINE.terms]) };
  }
  const p = subject.startsWith("project-") ? content.projects.find((x) => `project-${x.slug}` === subject) : undefined;
  if (p) {
    const repo = readRepos ? await readRepos(Object.values(p.links)).catch(() => "") : "";
    return { name: p.title, words: vocabWords([p.title, p.headline, p.kind, p.ctx, ...p.desc, ...p.tags, repo]) };
  }
  const r = subject.startsWith("experience-") ? content.experience.find((x) => `experience-${x.slug}` === subject) : undefined;
  if (r) return { name: `${r.role} at ${r.org}`, words: vocabWords([r.role, r.org, ...r.desc, ...r.tags]) };
  return null;
}

/** What the whiteboard may draw about each subject: the vocabulary groundDiagram (diagram.ts) checks labels against,
 *  built only from what is published. A project: its title, headline, kind, ctx, description and tags, plus its linked
 *  repo's README and file names; a GitHub-only public repo of his: its name, description, language, README and file
 *  names; a role: its role, org, description and tags; the site: SITE_FEATURES, the stack and SITE_ARCH; RAG itself:
 *  its pipeline (shared with X-ray). Server use, but pure (relative imports, the repo reader injected) so node:test can
 *  load it. */
import type { Content } from "../content/types.ts";
import { RAG_PIPELINE, SITE_ARCH, SITE_FEATURES } from "./site-facts.ts";
import { vocabWords } from "./diagram.ts";
import { githubUser, linkedRepos, repoSubject, repoSubjects, type RepoEntry } from "./repos.ts";

/** A subject's display name (for the refusal) and its vocabulary. */
export type SubjectVocab = { name: string; words: ReadonlySet<string> };
/** Reads the README and file list of the owner's repos named in `repos`; "" when there are none. */
export type RepoReader = (repos: string[]) => Promise<string>;

/** The subjects draw_diagram may take this turn, from the published content and his public repos: every project and
 *  role, each GitHub-only repo (repo-<name>; a featured repo is its project), the site, RAG. */
export function diagramSubjects(content: Pick<Content, "projects" | "experience">, repos: readonly RepoEntry[] = []): string[] {
  return [...content.projects.map((p) => `project-${p.slug}`), ...content.experience.map((r) => `experience-${r.slug}`), ...repoSubjects(repos), "site", "rag"];
}

/** The vocabulary of `subject`, or null when it names nothing published (a repo subject must be one of `repos`, this
 *  turn's allowed list, and GitHub-only). A failed repo read only narrows a project's vocabulary to its page, and a
 *  repo's to its name, description and language. */
export async function vocabFor(subject: string, content: Content, readRepos?: RepoReader, repos: readonly RepoEntry[] = []): Promise<SubjectVocab | null> {
  if (subject === "site") {
    return { name: "this site", words: vocabWords([SITE_FEATURES, ...Object.keys(content.stack), ...Object.values(content.stack).flat(), ...SITE_ARCH]) };
  }
  if (subject === "rag") {
    return { name: "how RAG works", words: vocabWords([...RAG_PIPELINE.nodes.flatMap((n) => [n.label, n.does]), ...RAG_PIPELINE.terms]) };
  }
  const p = subject.startsWith("project-") ? content.projects.find((x) => `project-${x.slug}` === subject) : undefined;
  if (p) {
    const user = githubUser(content.links.github);
    const names = user ? linkedRepos(Object.values(p.links), user) : [];
    const repo = readRepos && names.length ? await readRepos(names).catch(() => "") : "";
    return { name: p.title, words: vocabWords([p.title, p.headline, p.kind, p.ctx, ...p.desc, ...p.tags, repo]) };
  }
  const g = subject.startsWith("repo-") ? repos.find((x) => !x.project && repoSubject(x.name) === subject) : undefined;
  if (g) {
    const repo = readRepos ? await readRepos([g.name]).catch(() => "") : "";
    return { name: `his ${g.name} repo on GitHub`, words: vocabWords([g.name, g.description, g.language, repo]) };
  }
  const r = subject.startsWith("experience-") ? content.experience.find((x) => `experience-${x.slug}` === subject) : undefined;
  if (r) return { name: `${r.role} at ${r.org}`, words: vocabWords([r.role, r.org, ...r.desc, ...r.tags]) };
  return null;
}

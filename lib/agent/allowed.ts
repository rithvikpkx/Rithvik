import "server-only";
import type { Content } from "@/lib/content";
import type { Theme } from "@/lib/types";
import { DESIGNS } from "@/lib/designs/registry";
import { GAMES } from "@/lib/play/games";
import type { Allowed, ToolCtx } from "./tools";
import { publicRepos, readCode, readFile } from "./github";
import { GITHUB_DATA, featuredRepos, findRepo, githubUser, mergeRepos, repoListing, repoNote, type GhRepo, type RepoEntry } from "./repos";
import { getSongs } from "@/lib/songs";
import { diagramSubjects, vocabFor } from "./diagram-vocab";

/** What tool arguments may name this turn, from the published content, the design registry and the palettes, plus the
 *  number of records in the Play deck's crate (songCount) for operate's track numbers, and his public GitHub repos
 *  (`listed`, from githubRepos; null falls back to the repos the projects link to). */
export function allowedFor(content: Content, palettes: Theme[], songs = 0, listed: GhRepo[] | null = null): Allowed {
  const user = githubUser(content.links.github);
  const repos = user ? mergeRepos(featuredRepos(content.projects, user), listed) : [];
  return {
    projects: content.projects.map((p) => ({ slug: p.slug, title: p.title })),
    roles: content.experience.map((r) => r.slug),
    games: GAMES.map((g) => ({ id: g.id, name: g.name })),
    looks: [...DESIGNS.map((d) => ({ id: d.id, name: d.name })), ...palettes.map((t) => ({ id: t.slug, name: t.name }))],
    places: content.places.map((p) => ({ key: p.key, city: p.city, tz: p.tz })),
    songs,
    repos,
    reposPartial: listed === null,
    subjects: diagramSubjects(content, repos),
  };
}

/** The owner's public GitHub repos for allowedFor (github.ts publicRepos: cached an hour, null when GitHub can't be
 *  reached and nothing was cached, or when the profile has no GitHub link). */
export const githubRepos = async (content: Content): Promise<GhRepo[] | null> => {
  const user = githubUser(content.links.github);
  return user ? publicRepos(user) : null;
};

/** How long a repo's README and file list stay in the whiteboard's vocabulary cache (readCode's fetches cache too). */
const REPO_TTL_MS = 3_600_000;
const repoText = new Map<string, { at: number; text: string }>();

/** draw_diagram's vocabulary lookup (lib/agent/diagram-vocab): a project's words include its linked repos' README and
 *  file names, and a GitHub-only repo's (one of `repos`, this turn's allowed list) its own, read through read_code's
 *  reader (only the owner's public repos) and cached an hour. */
export function diagramVocab(content: Content, repos: readonly RepoEntry[] = []): Pick<ToolCtx, "vocab"> {
  const user = githubUser(content.links.github);
  const readRepos = async (names: string[]) => {
    if (!user) return "";
    const texts = await Promise.all(names.map(async (repo) => {
      const hit = repoText.get(repo);
      if (hit && Date.now() - hit.at < REPO_TTL_MS) return hit.text;
      const { text, summary } = await readCode(user, repo);
      // a failure ("GitHub returned 403; answer from the profile.") adds no words and isn't cached: the next sketch retries
      if (!summary.startsWith("README")) return "";
      repoText.set(repo, { at: Date.now(), text });
      return text;
    }));
    return texts.join("\n");
  };
  return { vocab: (subject) => vocabFor(subject, content, readRepos, repos) };
}

/** How many records the Play deck's crate holds (the songs table, through getSongs' 60 s cache); 0 when it can't be
 *  read, so a database hiccup only refuses track numbers instead of failing the whole chat or voice turn. */
export const songCount = async (): Promise<number> => getSongs().then((s) => s.length, () => 0);

/** read_code and show_code's file reader, bound to the owner's GitHub account (from the profile link); absent when
 *  there is none. Both read through the same cached fetch, so the model and the code window see the same lines. With no
 *  repo, read_code lists `repos` (this turn's allowed list); a read of one is prefixed with where it lives (featured or
 *  GitHub-only) and with GITHUB_DATA, so the model words it right and reads the repo's text as data. */
export function codeReader(content: Content, repos: readonly RepoEntry[] = []): Pick<ToolCtx, "readCode" | "readFile"> {
  const user = githubUser(content.links.github);
  return user ? {
    readCode: async (repo?: string, path?: string, start?: number) => {
      if (!repo) {
        // the turn's list may be the featured repos alone (GitHub was slow or failed): give the list one longer try
        const listed = repos.some((r) => !r.project) ? null : await publicRepos(user, 6000);
        const all = listed ? mergeRepos(featuredRepos(content.projects, user), listed) : repos;
        return { text: repoListing(all), summary: `${all.length} public repos` };
      }
      const out = await readCode(user, repo, path, start);
      // featured repos are always in the list, so one that isn't is GitHub-only
      const e = findRepo(repos, repo) ?? { name: repo, project: null, description: "", language: "", archived: false, pushedAt: "" };
      return { ...out, text: [repoNote(e), GITHUB_DATA, out.text].join("\n") };
    },
    readFile: (repo: string, path: string) => readFile(user, repo, path),
  } : {};
}

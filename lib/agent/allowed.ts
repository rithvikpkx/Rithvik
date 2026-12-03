import "server-only";
import type { Content } from "@/lib/content";
import type { Theme } from "@/lib/types";
import { DESIGNS } from "@/lib/designs/registry";
import { GAMES } from "@/lib/play/games";
import type { Allowed, ToolCtx } from "./tools";
import { githubUser, linkedRepos, readCode, readFile } from "./github";
import { getSongs } from "@/lib/songs";
import { diagramSubjects, vocabFor } from "./diagram-vocab";

/** What tool arguments may name this turn, from the published content, the design registry and the palettes, plus the
 *  number of records in the Play deck's crate (songCount) for operate's track numbers. */
export function allowedFor(content: Content, palettes: Theme[], songs = 0): Allowed {
  return {
    projects: content.projects.map((p) => ({ slug: p.slug, title: p.title })),
    roles: content.experience.map((r) => r.slug),
    games: GAMES.map((g) => ({ id: g.id, name: g.name })),
    looks: [...DESIGNS.map((d) => ({ id: d.id, name: d.name })), ...palettes.map((t) => ({ id: t.slug, name: t.name }))],
    places: content.places.map((p) => ({ key: p.key, city: p.city, tz: p.tz })),
    songs,
    repos: (() => { const u = githubUser(content.links.github); return u ? linkedRepos(content.projects.flatMap((p) => Object.values(p.links)), u) : []; })(),
    subjects: diagramSubjects(content),
  };
}

/** How long a repo's README and file list stay in the whiteboard's vocabulary cache (readCode's fetches cache too). */
const REPO_TTL_MS = 3_600_000;
const repoText = new Map<string, { at: number; text: string }>();

/** draw_diagram's vocabulary lookup (lib/agent/diagram-vocab): a project's words include its linked repos' README and
 *  file names, read through read_code's reader (only the owner's repos) and cached an hour. */
export function diagramVocab(content: Content): Pick<ToolCtx, "vocab"> {
  const user = githubUser(content.links.github);
  const readRepos = async (urls: string[]) => {
    if (!user) return "";
    const texts = await Promise.all(linkedRepos(urls, user).map(async (repo) => {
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
  return { vocab: (subject) => vocabFor(subject, content, readRepos) };
}

/** How many records the Play deck's crate holds (the songs table, through getSongs' 60 s cache); 0 when it can't be
 *  read, so a database hiccup only refuses track numbers instead of failing the whole chat or voice turn. */
export const songCount = async (): Promise<number> => getSongs().then((s) => s.length, () => 0);

/** read_code and show_code's file reader, bound to the owner's GitHub account (from the profile link); absent when
 *  there is none. Both read through the same cached fetch, so the model and the code window see the same lines. */
export function codeReader(content: Content): Pick<ToolCtx, "readCode" | "readFile"> {
  const user = githubUser(content.links.github);
  return user ? {
    readCode: (repo?: string, path?: string, start?: number) => readCode(user, repo, path, start),
    readFile: (repo: string, path: string) => readFile(user, repo, path),
  } : {};
}

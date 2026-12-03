import "server-only";
import type { Content } from "@/lib/content";
import type { Theme } from "@/lib/types";
import { DESIGNS } from "@/lib/designs/registry";
import { GAMES } from "@/lib/play/games";
import type { Allowed, ToolCtx } from "./tools";
import { githubUser, linkedRepos, readCode } from "./github";
import { getSongs } from "@/lib/songs";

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
  };
}

/** How many records the Play deck's crate holds (the songs table, through getSongs' 60 s cache); 0 when it can't be
 *  read, so a database hiccup only refuses track numbers instead of failing the whole chat or voice turn. */
export const songCount = async (): Promise<number> => getSongs().then((s) => s.length, () => 0);

/** read_code bound to the owner's GitHub account (from the profile link); absent when there is none. */
export function codeReader(content: Content): Pick<ToolCtx, "readCode"> {
  const user = githubUser(content.links.github);
  return user ? { readCode: (repo?: string, path?: string) => readCode(user, repo, path) } : {};
}

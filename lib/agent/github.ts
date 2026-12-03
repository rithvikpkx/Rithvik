import "server-only";
import { fileHref, fileText, numberLines, rangeHeader, type FileText } from "./code";
import { isPublicRepo, oneLine, publicOwnRepos, type GhRepo } from "./repos";

/** Reads Rithvik's public GitHub code for the agent's read_code tool: a repo's README and file tree, or one file; one
 *  file's text for the code window (readFile, show_code); and the list of his public repos (publicRepos). Responses are
 *  cached an hour (next fetch cache), so the unauthenticated 60/hr limit is rarely touched; GITHUB_TOKEN raises it if
 *  set. Only public repos are read, whatever the token can see: the list and each repo's own metadata are checked by
 *  their visibility fields (isPublicRepo), and the authenticated /user/repos endpoint is never called. Never throws: a
 *  failure becomes a short sentence for the model, or null for the list. */

const API = "https://api.github.com";
const MAX_FILE = 8000; // characters of one file the model sees per read (numbered, cut at a whole line)
const MAX_BYTES = 200_000; // a bigger file is refused: generated or vendored, not something to read or walk through
const MAX_TREE = 150;  // paths listed from a repo's tree
const PER_PAGE = 100, MAX_PAGES = 3; // the repo list: up to 300 repos in at most three requests an hour
const LIST_TTL_MS = 3_600_000; // a good list is reused this long
const LIST_RETRY_MS = 300_000; // after a failure (often the shared 60/hr limit) the list isn't asked for again this long

const headers = (raw = false): HeadersInit => ({
  Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
  "User-Agent": "rithvik.ai-agent",
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
});
const get = (url: string, raw = false) => fetch(url, { headers: headers(raw), next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) });
/** A repo's own metadata, the one visibility gate before any of its files is fetched. With GITHUB_TOKEN set (which may
 *  see private repos) it is never served from cache, so a repo made private is refused at once; without one GitHub
 *  itself hides private repos, so the cached get() is enough. */
const getMeta = (url: string) => process.env.GITHUB_TOKEN
  ? fetch(url, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(8000) })
  : get(url);

let listed: { user: string; at: number; repos: GhRepo[] } | null = null;
let listFailedAt = 0;
let listing: Promise<GhRepo[] | null> | null = null;

/** `user`'s public repos: every page of /users/<user>/repos?type=owner, filtered by publicOwnRepos and kept an hour.
 *  When GitHub fails, rate-limits or takes longer than `waitMs` (a chat turn waits on this), the last good list is
 *  returned (readFile re-checks each repo is still public), or null when there is none, so the caller falls back to
 *  the repos linked from the site; a slow fetch carries on for the next turn, and a failed one is not retried for a
 *  while. */
export function publicRepos(user: string, waitMs = 2000): Promise<GhRepo[] | null> {
  const now = Date.now();
  const last = listed?.user === user ? listed : null;
  if (last && now - last.at < LIST_TTL_MS) return Promise.resolve(last.repos);
  if (now - listFailedAt < LIST_RETRY_MS) return Promise.resolve(last?.repos ?? null);
  // one fetch at a time per instance: concurrent turns share it
  listing ??= (async () => {
    try {
      const all: unknown[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await get(`${API}/users/${encodeURIComponent(user)}/repos?type=owner&per_page=${PER_PAGE}&page=${page}`);
        if (!r.ok) throw new Error(`GitHub ${r.status}`);
        const batch: unknown = await r.json();
        if (!Array.isArray(batch)) throw new Error("not a list");
        all.push(...batch);
        if (batch.length < PER_PAGE) break;
      }
      listed = { user, at: Date.now(), repos: publicOwnRepos(all, user) };
      return listed.repos;
    } catch (e) {
      listFailedAt = Date.now();
      console.warn("[rag] github repo list failed:", e instanceof Error ? e.message : e);
      return last?.repos ?? null;
    } finally {
      listing = null;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<GhRepo[] | null>((done) => { timer = setTimeout(() => done(last?.repos ?? null), waitMs); });
  return Promise.race([listing, late]).finally(() => clearTimeout(timer));
}

type RepoMeta = { default_branch: string; description: string | null; language: string | null };

/** A repo's metadata when it is public and `user`'s, else a sentence for the model. A repo made private after it was
 *  listed (fresh metadata when a token is set), or moved to another owner (GitHub follows with a redirect), is refused
 *  here. */
async function publicMeta(user: string, repo: string): Promise<RepoMeta | string> {
  const r = await getMeta(`${API}/repos/${user}/${encodeURIComponent(repo)}`);
  if (!r.ok) return `Repo ${repo} not reachable (${r.status}).`;
  const m: unknown = await r.json();
  return isPublicRepo(m, user) ? (m as RepoMeta) : `${repo} is not one of his public repos, so it can't be read.`;
}

/** fileText's refusals, worded for the model after the path. */
const WHY: Record<Exclude<FileText, { ok: true }>["why"], string> = {
  "not a file": "is not a file (a folder or a link): pick a file from the repo's file list",
  elsewhere: "points at another file, so it can't be shown",
  "too large": `is too large to read (over ${MAX_BYTES / 1000} KB)`,
  binary: "is a binary file",
};

/** One file's text and its page on GitHub, or why it can't be read (worded for the model). */
export type FileRead = { ok: true; body: string; href: string } | { ok: false; error: string; summary: string };

/** One file of `user`'s repo as text, through the same cached get() whether the model reads it (read_code) or the
 *  code window shows it (show_code), so both number the same lines. A repo that isn't public, folders, links, files
 *  over MAX_BYTES and binary files are refused (publicMeta, fileText).
 *  `href` is built here from the names the caller already allow-listed; the model never supplies a link. */
export async function readFile(user: string, repo: string, path: string): Promise<FileRead> {
  try {
    const where = path.split("/").map(encodeURIComponent).join("/");
    // the JSON form, not raw: it states the type, the real path (a symlink resolves to its target) and the byte size
    // the visibility check first, never in parallel: with a token, a private repo's file is not even fetched
    const meta = await publicMeta(user, repo);
    if (typeof meta === "string") return { ok: false, error: meta, summary: "repo unavailable" };
    const r = await get(`${API}/repos/${user}/${encodeURIComponent(repo)}/contents/${where}`);
    if (!r.ok) return { ok: false, error: `No file ${path} in ${repo} (${r.status}).`, summary: "file not found" };
    const f = fileText(await r.json(), path, MAX_BYTES);
    if (!f.ok) return { ok: false, error: `${path} ${WHY[f.why]}.`, summary: f.why === "elsewhere" ? "not shown" : f.why };
    // HEAD resolves to the default branch, the one the contents API just read
    return { ok: true, body: f.body, href: fileHref(user, repo, path) };
  } catch {
    return { ok: false, error: "GitHub timed out; answer from the profile.", summary: "GitHub unavailable" };
  }
}

/** The tool's text for the model plus a one-line summary for the visible tool row: a repo's README and file list, or
 *  with a path one file as numbered lines under a "lines 1-212 of 640" header, from line `start`, so a long file can be
 *  read in parts. The list of repos (no repo named) is codeReader's, from the checked entries. */
export async function readCode(user: string, repo: string, path?: string, start = 1): Promise<{ text: string; summary: string }> {
  try {
    const base = `${API}/repos/${user}/${encodeURIComponent(repo)}`;
    if (path) {
      const f = await readFile(user, repo, path);
      if (!f.ok) return { text: f.error, summary: f.summary };
      const n = numberLines(f.body, MAX_FILE, start);
      if (!n.to) return { text: `${repo}/${path} has ${n.total} lines; nothing from line ${start}.`, summary: "past the end" };
      const more = n.to < n.total ? ` Call again with start ${n.to + 1} for the next part.` : "";
      return { text: `${repo}/${path} (${rangeHeader(n)}; each line starts with its number).${more}\n${n.text}`, summary: `${path} · ${rangeHeader(n)}` };
    }
    const m = await publicMeta(user, repo);
    if (typeof m === "string") return { text: m, summary: "repo unavailable" };
    const [tree, readme] = await Promise.all([get(`${base}/git/trees/${m.default_branch}?recursive=1`), get(`${base}/readme`, true)]);
    const paths = tree.ok ? ((await tree.json()) as { tree: { path: string; type: string }[] }).tree.filter((t) => t.type === "blob").map((t) => t.path) : [];
    const rd = readme.ok ? (await readme.text()).slice(0, MAX_FILE) : "(no README)";
    return {
      text: `Repo ${repo}${m.language ? ` (${m.language})` : ""}${m.description ? `: ${oneLine(m.description)}` : ""}\nFiles (${paths.length}${paths.length > MAX_TREE ? `, first ${MAX_TREE}` : ""}):\n${paths.slice(0, MAX_TREE).join("\n")}\n\nREADME:\n${rd}`,
      summary: `README + ${paths.length} files`,
    };
  } catch {
    return { text: "GitHub timed out; answer from the profile.", summary: "GitHub unavailable" };
  }
}

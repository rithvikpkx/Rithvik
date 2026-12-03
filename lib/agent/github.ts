import "server-only";
import { fileText, numberLines, rangeHeader, type FileText } from "./code";

/** Reads Rithvik's public GitHub code for the agent's read_code tool: a repo's README and file tree, or one file, or a
 *  list of his public repos; and one file's text for the code window (readFile, show_code). Responses are cached an
 *  hour (next fetch cache), so the unauthenticated 60/hr limit is rarely touched; GITHUB_TOKEN raises it if set.
 *  Never throws: a failure becomes a short sentence for the model. */

const API = "https://api.github.com";
const MAX_FILE = 8000; // characters of one file the model sees per read (numbered, cut at a whole line)
const MAX_BYTES = 200_000; // a bigger file is refused: generated or vendored, not something to read or walk through
const MAX_TREE = 150;  // paths listed from a repo's tree

const headers = (raw = false): HeadersInit => ({
  Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
  "User-Agent": "rithvik.ai-agent",
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
});
const get = (url: string, raw = false) => fetch(url, { headers: headers(raw), next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) });

/** The GitHub user from a profile URL like https://github.com/rithvikpkx. */
export const githubUser = (url: string): string | null => url.match(/github\.com\/([A-Za-z0-9-]{1,39})\/?$/)?.[1] ?? null;

/** Repo names (owner must be `user`) linked from the project pages. */
export function linkedRepos(urls: string[], user: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    const m = u.match(/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/);
    if (m && m[1].toLowerCase() === user.toLowerCase()) out.add(m[2]);
  }
  return [...out];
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
 *  code window shows it (show_code), so both number the same lines. Folders, links, files over MAX_BYTES and binary
 *  files are refused (fileText).
 *  `href` is built here from the names the caller already allow-listed; the model never supplies a link. */
export async function readFile(user: string, repo: string, path: string): Promise<FileRead> {
  try {
    const where = path.split("/").map(encodeURIComponent).join("/");
    // the JSON form, not raw: it states the type, the real path (a symlink resolves to its target) and the byte size
    const r = await get(`${API}/repos/${user}/${encodeURIComponent(repo)}/contents/${where}`);
    if (!r.ok) return { ok: false, error: `No file ${path} in ${repo} (${r.status}).`, summary: "file not found" };
    const f = fileText(await r.json(), path, MAX_BYTES);
    if (!f.ok) return { ok: false, error: `${path} ${WHY[f.why]}.`, summary: f.why === "elsewhere" ? "not shown" : f.why };
    // HEAD resolves to the default branch, the one the contents API just read
    return { ok: true, body: f.body, href: `https://github.com/${user}/${encodeURIComponent(repo)}/blob/HEAD/${where}` };
  } catch {
    return { ok: false, error: "GitHub timed out; answer from the profile.", summary: "GitHub unavailable" };
  }
}

/** The tool's text for the model plus a one-line summary for the visible tool row. A file comes back as numbered lines
 *  under a "lines 1-212 of 640" header, from line `start`, so a long file can be read in parts. */
export async function readCode(user: string, repo?: string, path?: string, start = 1): Promise<{ text: string; summary: string }> {
  try {
    if (!repo) {
      const r = await get(`${API}/users/${user}/repos?per_page=50&sort=updated`);
      if (!r.ok) return { text: `GitHub returned ${r.status}; answer from the profile.`, summary: "GitHub unavailable" };
      const list = (await r.json()) as { name: string; description: string | null; language: string | null; fork: boolean }[];
      const own = list.filter((x) => !x.fork);
      return { text: own.map((x) => `- ${x.name}${x.language ? ` (${x.language})` : ""}${x.description ? `: ${x.description}` : ""}`).join("\n"), summary: `${own.length} public repos` };
    }
    const base = `${API}/repos/${user}/${encodeURIComponent(repo)}`;
    if (path) {
      const f = await readFile(user, repo, path);
      if (!f.ok) return { text: f.error, summary: f.summary };
      const n = numberLines(f.body, MAX_FILE, start);
      if (!n.to) return { text: `${repo}/${path} has ${n.total} lines; nothing from line ${start}.`, summary: "past the end" };
      const more = n.to < n.total ? ` Call again with start ${n.to + 1} for the next part.` : "";
      return { text: `${repo}/${path} (${rangeHeader(n)}; each line starts with its number).${more}\n${n.text}`, summary: `${path} · ${rangeHeader(n)}` };
    }
    const meta = await get(base);
    if (!meta.ok) return { text: `Repo ${repo} not reachable (${meta.status}).`, summary: "repo unavailable" };
    const m = (await meta.json()) as { default_branch: string; description: string | null; language: string | null };
    const [tree, readme] = await Promise.all([get(`${base}/git/trees/${m.default_branch}?recursive=1`), get(`${base}/readme`, true)]);
    const paths = tree.ok ? ((await tree.json()) as { tree: { path: string; type: string }[] }).tree.filter((t) => t.type === "blob").map((t) => t.path) : [];
    const rd = readme.ok ? (await readme.text()).slice(0, MAX_FILE) : "(no README)";
    return {
      text: `Repo ${repo}${m.language ? ` (${m.language})` : ""}${m.description ? `: ${m.description}` : ""}\nFiles (${paths.length}${paths.length > MAX_TREE ? `, first ${MAX_TREE}` : ""}):\n${paths.slice(0, MAX_TREE).join("\n")}\n\nREADME:\n${rd}`,
      summary: `README + ${paths.length} files`,
    };
  } catch {
    return { text: "GitHub timed out; answer from the profile.", summary: "GitHub unavailable" };
  }
}

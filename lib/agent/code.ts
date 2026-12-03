/** Code walk: the pure half. One numbering of a file's lines is shared by what the model reads (read_code, through
 *  numberLines) and what the visitor sees (the code window, through viewWindow), so a line the model names is the line
 *  that glows. Also the checks a walk passes on the server (checkSteps, blockedPath) and the parser the page rebuilds
 *  the walk through (parseWalk). Pure (no "@/" imports) so node:test can load it. */

/** One narrated range: lines `from`..`to` (1-based, inclusive) and the sentence spoken while they glow. */
export type CodeStep = { from: number; to: number; say: string };
/** A stretch of a file as the window shows it: `lines[0]` is line `start`; the file has `total` lines. */
export type CodeView = { start: number; lines: string[]; total: number };
/** A whole walk, built by the server. `href` is the file on GitHub, made from allow-listed names (never the model's). */
export type CodeWalk = CodeView & { repo: string; path: string; lang: string; steps: CodeStep[]; href: string };

export const MAX_WALK_STEPS = 6;
export const MAX_SAY = 240;
/** A step glows at most this many lines: more than a screenful can't be "this part". */
export const MAX_RANGE = 60;
/** The window shows at most this many lines and characters of a file. */
export const VIEW_LINES = 400;
export const VIEW_CHARS = 24_000;
/** Longer lines are cut (minified bundles): the window scrolls sideways, but not for kilobytes. */
export const MAX_LINE = 400;
/** Lines kept above the first step when the window has to start partway down a long file. */
const VIEW_LEAD = 3;

/** A file's lines as GitHub counts them: CRLF folded, and a final newline ends the last line rather than adding an
 *  empty one. Over-long lines are cut. */
export function splitLines(body: string): string[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines.map((l) => (l.length > MAX_LINE ? `${l.slice(0, MAX_LINE)}…` : l));
}

/** "  12|code" for each line from `start`, stopping at the last whole line that fits in `maxChars` (never mid-line;
 *  always at least one). `from`..`to` is what was kept (0..0 for an empty file or a start past the end). */
export function numberLines(body: string, maxChars: number, start = 1): { text: string; from: number; to: number; total: number } {
  const lines = splitLines(body), total = body ? lines.length : 0;
  const from = Number.isNaN(start) ? 1 : Math.max(1, Math.floor(start)); // NaN would make every comparison false
  const out: string[] = [];
  let used = 0;
  for (let n = from; n <= total; n++) {
    const row = `${String(n).padStart(4)}|${lines[n - 1]}`;
    if (out.length && used + row.length + 1 > maxChars) break;
    out.push(row);
    used += row.length + 1; // the newline that joins it
  }
  return out.length ? { text: out.join("\n"), from, to: from + out.length - 1, total } : { text: "", from: 0, to: 0, total };
}

/** The header that goes with numberLines' text: "lines 1-212 of 640". */
export const rangeHeader = (r: { from: number; to: number; total: number }): string => `lines ${r.from}-${r.to} of ${r.total}`;

/** What the code window shows: the whole file when it fits (VIEW_LINES lines and VIEW_CHARS characters), else that much
 *  of it starting just above line `from` (the walk's first step), pulled back so the window stays full near the end. */
export function viewWindow(body: string, from = 1): CodeView {
  const all = splitLines(body), total = body ? all.length : 0;
  const fits = total <= VIEW_LINES && body.length <= VIEW_CHARS;
  let start = fits || !(from <= total) ? 1 : Math.max(1, Math.floor(from) - VIEW_LEAD);
  let end = start - 1, used = 0; // lines start..end are in the window, `used` characters with their newlines
  const room = (n: number) => end - start + 1 < VIEW_LINES && used + all[n - 1].length + 1 <= VIEW_CHARS;
  while (end < total && (end < start || room(end + 1))) used += all[end++].length + 1; // always at least one line
  // reached the end with room to spare: take lines from above instead, so a step near the end isn't on a near-empty
  // page. Counted in characters too, or a short file of long lines would start at line 1 and lose its last steps.
  while (end === total && start > 1 && room(start - 1)) used += all[--start - 1].length + 1;
  return { start, lines: all.slice(start - 1, end), total };
}

/** The last line number a view shows. */
export const viewEnd = (v: CodeView): number => v.start + v.lines.length - 1;

/** True when every step sits inside the lines shown (start <= from <= to <= end) and glows at most MAX_RANGE lines. */
export function checkSteps(steps: readonly CodeStep[], view: CodeView): boolean {
  const end = viewEnd(view);
  return steps.length > 0 && steps.every((s) => Number.isInteger(s.from) && Number.isInteger(s.to)
    && view.start <= s.from && s.from <= s.to && s.to <= end && s.to - s.from < MAX_RANGE);
}

/** Rebuilds model-supplied steps: whole line numbers and a spoken line cleaned by `clean` (the caller's plain-text
 *  filter). At most MAX_WALK_STEPS are kept; null when there is none or any step is malformed. Ranges are checked against
 *  the file later (checkSteps), once it has been fetched. */
export function cleanSteps(raw: unknown, clean: (v: unknown, max: number) => string): CodeStep[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const steps: CodeStep[] = [];
  for (const r of raw.slice(0, MAX_WALK_STEPS)) {
    if (!r || typeof r !== "object") return null;
    const { from, to, say } = r as Record<string, unknown>;
    const line = clean(say, MAX_SAY);
    if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 1 || (to as number) < (from as number) || !line) return null;
    steps.push({ from: from as number, to: to as number, say: line });
  }
  return steps;
}

/** File extension (or bare file name) to the highlighter's grammar id (lib/code/highlight.ts LANGS). */
export const LANG_BY_EXT: Record<string, string> = {
  js: "js", jsx: "js", mjs: "js", cjs: "js", ts: "js", tsx: "js", gs: "js",
  py: "py", ipynb: "json", json: "json",
  c: "c", h: "c", cc: "c", cpp: "c", hpp: "c", ino: "c", java: "c", cs: "c", glsl: "c",
  go: "go", rs: "rs", sql: "sql",
  css: "css", scss: "css", html: "html", htm: "html", xml: "html", svg: "html", vue: "html",
  sh: "sh", bash: "sh", zsh: "sh", yml: "sh", yaml: "sh", toml: "sh", dockerfile: "sh", makefile: "sh",
};

/** The grammar for a path, by its extension or, without one, its file name (Dockerfile, Makefile); "text" when unknown. */
export function langOf(path: string): string {
  const name = path.split("/").pop()!.toLowerCase();
  return LANG_BY_EXT[name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name] ?? "text";
}

/** Paths never read or shown even from a public repo, in case a secret was committed by accident: .env files, private
 *  keys (*.pem, *.key, keystores, SSH keys), package-manager and login credential files, and anything whose path says
 *  secret or credential. Judged per segment, so a trailing slash or padding can't slip a key past an end anchor. */
export function blockedPath(path: string): boolean {
  const p = path.toLowerCase();
  return /secret|credential/.test(p) || p.split("/").map((seg) => seg.trim()).some((seg) =>
    seg.startsWith(".env") || /\.(pem|key|p12|pfx|jks|keystore)$/.test(seg)
    || /^id_(rsa|dsa|ecdsa|ed25519)$/.test(seg) || /^\.(npmrc|pypirc|netrc|pgpass|htpasswd)$/.test(seg));
}

const NAME = /^[\w.\-]{1,100}$/;
/** A repo path as read_code accepts it: plain characters only, every segment a real name (no empty, "." or ".."
 *  segment and no padding spaces, so the path GitHub resolves is the path that was checked), never a blocked path. */
export const okPath = (path: string): boolean => /^[\w.\-/ ]{1,200}$/.test(path)
  && path.split("/").every((seg) => seg && seg === seg.trim() && seg !== "." && seg !== "..") && !blockedPath(path);

/** A file's text from GitHub's contents API reply (JSON, base64 content), or why it can't be read. */
export type FileText = { ok: true; body: string } | { ok: false; why: "not a file" | "elsewhere" | "too large" | "binary" };

/** Checks a contents API reply for `path` before decoding it: a directory (an array), a submodule or an unresolved
 *  symlink is not a file; a symlink GitHub resolved to another file is refused (its target never passed blockedPath);
 *  over `maxBytes` (GitHub's own byte count, so before any decoding) is too large; a NUL byte means binary. */
export function fileText(raw: unknown, path: string, maxBytes: number): FileText {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, why: "not a file" };
  const f = raw as Record<string, unknown>;
  if (f.type !== "file") return { ok: false, why: "not a file" };
  if (f.path !== path) return { ok: false, why: "elsewhere" };
  if (typeof f.size !== "number" || f.size > maxBytes) return { ok: false, why: "too large" };
  // files over 1 MB come with encoding "none" and no content; the size check above already refused those
  if (f.encoding !== "base64" || typeof f.content !== "string") return { ok: false, why: "too large" };
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(f.content.replace(/\s/g, "")), (c) => c.charCodeAt(0)); } catch { return { ok: false, why: "not a file" }; }
  if (bytes.includes(0)) return { ok: false, why: "binary" };
  return { ok: true, body: new TextDecoder().decode(bytes) };
}

/** The GitHub page of `path` in `user`'s `repo` on its default branch, each segment encoded. The server builds a
 *  walk's link with it from allow-listed names; the page checks a walk's link against it. */
export const fileHref = (user: string, repo: string, path: string): string =>
  `https://github.com/${user}/${encodeURIComponent(repo)}/blob/HEAD/${path.split("/").map(encodeURIComponent).join("/")}`;

/** Rebuilds a walk that crossed the network (the page trusts no frame): every field re-checked, the link accepted only
 *  as the github.com page of this very repo and path, the lines re-capped, the steps re-validated against them. Null
 *  when anything is off. */
export function parseWalk(raw: unknown): CodeWalk | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const repo = str(r.repo), path = str(r.path), href = str(r.href), lang = str(r.lang);
  if (!NAME.test(repo) || !okPath(path)) return null;
  // the owner is the one part the page can't know; the rest must be the file on show, so no "../" can lead elsewhere
  const user = href.match(/^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\//)?.[1];
  if (!user || href !== fileHref(user, repo, path)) return null;
  if (!Array.isArray(r.lines) || !r.lines.length || r.lines.length > VIEW_LINES || !r.lines.every((l) => typeof l === "string" && l.length <= MAX_LINE + 1)) return null;
  const start = r.start, total = r.total;
  if (!Number.isInteger(start) || (start as number) < 1 || !Number.isInteger(total) || (total as number) < (start as number) + r.lines.length - 1) return null;
  const view: CodeView = { start: start as number, lines: r.lines as string[], total: total as number };
  // steps arrive already cleaned by the server; here they only lose control characters and are re-capped
  const steps = cleanSteps(r.steps, (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : ""));
  if (!steps || !checkSteps(steps, view)) return null;
  return { repo, path, lang: /^[a-z]{1,8}$/.test(lang) ? lang : "text", ...view, steps, href };
}

// Runs vercel-ignore.sh in a throwaway repo: 1 = Vercel builds, 0 = Vercel skips.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "vercel-ignore.sh");

test("builds only merged pull requests that touch code", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vercel-ignore-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();
  /** Commits one file under a title, then returns the script's exit code. */
  const run = (title, file, previous) => {
    writeFileSync(join(cwd, file), title);
    git("add", ".");
    git("-c", "commit.gpgsign=false", "commit", "-qm", title);
    const env = { ...process.env };
    delete env.VERCEL_GIT_PREVIOUS_SHA;
    if (previous) env.VERCEL_GIT_PREVIOUS_SHA = previous;
    return spawnSync("sh", [script], { cwd, env }).status;
  };
  try {
    git("init", "-q");
    assert.equal(run("chore: first", "a.ts"), 0);
    const deployed = git("rev-parse", "HEAD");
    assert.equal(run("feat: direct push", "b.ts", deployed), 0);
    assert.equal(run("fix: mentions (#3) midway", "b.ts", deployed), 0);
    assert.equal(run("docs: words (#4)", "c.md"), 0);
    assert.equal(run("docs: words (#5)", "d.md", deployed), 1, "code pushed since the last deploy still ships");
    assert.equal(run("feat: squash (#6)", "e.ts", deployed), 1);
    assert.equal(run("Merge pull request #7 from o/b", "f.ts", deployed), 1);
    const redeploy = { ...process.env, VERCEL_GIT_PREVIOUS_SHA: git("rev-parse", "HEAD") };
    assert.equal(spawnSync("sh", [script], { cwd, env: redeploy }).status, 1, "a manual redeploy builds");
    assert.equal(run("feat: unknown base (#8)", "g.ts", "0".repeat(40)), 1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

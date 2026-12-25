#!/bin/sh
# Vercel's "ignored build step" (vercel.json ignoreCommand): exit 1 builds, exit 0 skips.
# Builds only when HEAD is a merged pull request that changed something outside *.md and docs/.

# GitHub's two merge titles: "Merge pull request #12 from …" and "… (#12)". Rebase merges leave no mark, so never use them.
git log -1 --format=%s | grep -qE '^Merge pull request #[0-9]+|\(#[0-9]+\)$' || { echo "Skip: not a merged pull request"; exit 0; }

# Compare with the last deployed commit, so work skipped since then still counts; build when that commit is unknown.
base="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"
git cat-file -e "$base^{commit}" 2>/dev/null || exit 1
# Same commit as the live one = a manual redeploy (say, for a changed environment variable): build it.
[ "$(git rev-parse "$base")" = "$(git rev-parse HEAD)" ] && exit 1
git diff --quiet "$base" HEAD -- . ':(exclude)*.md' ':(exclude)docs/*'

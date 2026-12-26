# CLAUDE.md

Guidance for Claude Code in this repo. Project: a personal portfolio for **Rithvik Praveen Kumar** at [rithvik.ai](https://rithvik.ai) — a showcase plus a playground for live inline editing and an AI chatbot.

> **The v7 site is live** on `dev` and `main`. Plan and history: `docs/plans/v4-overhaul.md`. Design source of truth: `docs/mockups/v7/` (rules `CONTRACT.md`); porting pattern: `designs/PORTING.md`; shared interfaces: `docs/plans/step1-contract.md`.

## Stack

- **Next.js 16** (App Router), React 19, TypeScript; plain global CSS per component/design (no Tailwind classes in use)
- **Supabase** (Postgres + Auth) — `@supabase/ssr` for cookie sessions, `@supabase/supabase-js` for the server admin client. Auth is **passwordless OTP** (email code + magic link); the password column is unused by the UI.
- **Resend** — two distinct paths: (1) custom SMTP for Supabase Auth emails (`auth@rithvik.ai`); (2) the contact composer POSTs directly to the **Resend HTTP API** (`fetch` to `https://api.resend.com/emails`, no SDK) from `contact@rithvik.ai`. Verified domain `rithvik.ai` covers both.
- **Motion** (`motion/react`) for animation
- **OpenAI** over plain `fetch`, no SDK (`lib/openai.ts`); **Vercel** hosts it

Node 22, npm. `npm run dev` / `build` / `lint`.

## Rules

- Keep design philosophy simple; architecture minimal and clean.
- Each function: a 1–2 sentence description comment. Non-obvious lines: one short inline comment on WHY.
- Develop in **vertical slices** — keep work visible and testable end-to-end.
- Self-test before claiming done. `node_modules/.bin/tsc --noEmit` is the cheapest gate; a Vercel preview check (after the PR into `dev` merges) is next.

## CI/CD and branching

**A merged pull request is the only thing that deploys.** Pushing commits never builds anything, on any branch: deployment storage is capped at 10 GB, so each deployment should be one logical change. Two long-lived branches:

- **`dev`** — a PR merged here → preview at `rithvik-git-dev-rithvikpkx-7614s-projects.vercel.app`. User review happens here.
- **`main`** — a PR merged here → production at rithvik.ai. Only completed, tested work lands here.

How it is enforced: `vercel.json` `git.deploymentEnabled` turns every other branch off, and `ignoreCommand` (`scripts/vercel-ignore.sh`, tested) skips `dev`/`main` commits whose title is not a merged PR (`Merge pull request #N …` or `… (#N)`), and PRs that changed only `*.md`/`docs/` since the last deployment.

### New-feature workflow

1. Branch off `origin/dev` (`feat/…`, `fix/…`, `chore/…`). Commit each logical step (`feat:`/`fix:`/`chore:`/`revert:` prefixes per the log) and push as often as you like. There is no preview yet, so test locally (`npm run dev`, checks below).
2. When the whole change is ready, open one PR into `dev` and merge it: `gh pr create --base dev`, then `gh pr merge <N> --merge`. That builds the preview. Batch small fixes into one PR; don't open a PR per commit.
3. Only when the user explicitly says "merge to main", open a PR from `dev` with a descriptive title and a body that bullets the bundled feature areas, and merge it:
   ```
   gh pr create --base main --head dev --title "chore: merge dev → main (<bundle title>)" --body "<bullets>"
   gh pr merge <N> --merge --subject "chore: merge dev → main (<bundle title>) (#<N>)"
   ```
   Keep the `(#<N>)` at the end of a custom subject, or Vercel skips the build. Never use rebase merges: they leave no PR mark.
   A changed environment variable needs no PR: `vercel redeploy <live deployment url>` rebuilds the same commit.
4. Never push directly to `dev` or `main`. Never merge to `main` without explicit approval — production is a real domain.
5. Hotfixes are rare; branch off `main`, PR into `main`, then PR the same branch into `dev` so they don't drift.

Vercel deletes deployments after 30 days, so it is not an archive; past versions live in git (milestones: `docs/plans/feat-time-machine.md`).

### Verify before suggesting a merge

- `tsc --noEmit` clean, `eslint <touched files>` clean
- `next build` succeeds (catches Vercel bundling issues that don't show locally)
- Vercel preview on `dev` renders correctly — the **only** way to catch SSR/edge runtime bugs that pass `next build` locally
- DB migrations in `supabase/*.sql` applied to the linked project (`supabase db query --linked -f ...`) BEFORE the merge

## Where the detail lives

Each area has a rules file in `.claude/rules/`. It loads by itself when you read or edit a matching file. **If you work on an area another way (a script, a search, a plan, a question), read its file first.** Write new detail there, not here: this file is in every session's context, so keep it short.

| Area | File |
|---|---|
| The page: looks, palettes, shaders, content, Buffett | `.claude/rules/site.md` |
| The Play window: Artboard and Darkroom | `.claude/rules/play.md` |
| Hosting, domain, security headers | `.claude/rules/platform.md` |
| Edit mode and sign-in | `.claude/rules/editing-auth.md` |
| Email composer | `.claude/rules/email.md` |
| The agent and RAG | `.claude/rules/agent-rag.md` |
| Voice mode, Wingsuit, walks | `.claude/rules/voice-wingsuit.md` |
| Pixel dashboards and costs | `.claude/rules/dashboards.md` |
| The private handbook and ideas list | `.claude/rules/handbook-ideas.md` |
| Database and migrations | `.claude/rules/database.md` |
| Something is broken | `docs/explanations/troubleshooting.md` |

## Never

- Commit handbook or ideas text, or quote it in a PR or `docs/`: this repo is public, and both live only in Supabase (`npm run handbook`, `npm run ideas`). Add an idea only when the owner asks.
- Add a Supabase write policy keyed on `auth.role()`, or treat "has a session" as "is admin": server actions call `requireAuth()` and write with the service role.
- Use `createClient` from `@supabase/supabase-js` in the browser: `lib/supabase-browser.ts` needs `createBrowserClient` from `@supabase/ssr`.
- Point `siteUrl` at `www`: the apex `rithvik.ai` is the serving host.
- Add `pdf-parse` (breaks on Vercel; use `unpdf`), `'unsafe-eval'` in the CSP, a second WebGL context, or another 3D library.
- Let the model supply a URL, or save `rag.*` settings through `upsertSiteContent` (it embeds them).
- Bring back ElevenLabs, the voice blobs or the page breathing with the voice: the owner removed them.

## File layout cheat sheet

```
next.config.ts        — images, CSP + security headers, /preview → / redirect
app/
  (v7)/layout.tsx     — site root: design cookie → <html data-design data-theme>, palette tokens, BOOT_SCRIPT, EditModeProvider + EditModeOverlays, SEO metadata
  (v7)/page.tsx       — "/" = SitePage;  (v7)/work/[slug]/page.tsx — full site with that case open
  (v7)/core.css       — v7 base tokens, type, view-transition sweep, shared chrome primitives, lite toggle
  (plain)/            — /buffett (bare layout + page)
  (lab)/              — /lab/<stream> dev harnesses (noindex)
  icon.tsx / apple-icon.tsx / opengraph-image.tsx
  admin/actions.ts, admin/rag-actions.ts, admin/auth-helper.ts (requireAuth)
  api/chat/route.ts   — guard rails → rate limit → HyDE → match_primary + match_secondary → gpt-4o-mini stream → suggestions/actions trailer
  api/contact/route.ts — honeypot + validation + rate limit + Resend send
  auth/callback/route.ts — PKCE exchange → /?auth=ok or /?auth_error=…
designs/
  registry: lib/designs/registry.ts;  <id>/index.tsx + motion.ts + <id>.css;  classic/ (palettes);  PORTING.md
components/
  site/               — SitePage, SiteProvider, DesignProvider, ActiveDesign, switcher/, ShaderCanvas, LiteToggle (lab only), Glyph, Clock,
                        EditModeOverlays, overlays/*, agent/*, case/*, windows/*, play/*, layout/*, tether/*, mark/*, graph/*
  EditModeProvider, InlineLoginPanel, EditBar, EditMode.css, SecondaryContextPanel, EditableText, EditableTagList
  ThemeProvider, ThemeStyleInjector, SimpleMarkdown
lib/
  content/            — Content type, fixture, toContent (tested), getContent (cached)
  designs/            — registry (+ tested), server (getPalettes, getLook), types
  shader/             — GLSL head, runtime (one context, uniforms), helpers (tested)
  agent/, graph/, play/ — pure logic for the agent, knowledge graph, games (tested)
  assets/             — icons/logos, land, spinners/banner/commits, SITE_CREDITS
  supabase-browser.ts / supabase-server.ts, rate-limit.ts (tested), openai.ts (tested), embeddings.ts, chunk-text.ts,
  suggestion-protocol.ts, rag-settings.ts, chat-actions.ts, action-links.ts, suggestions.ts, transcript.ts,
  file-extractors.ts, sanitize-html.ts, themes.ts, words.ts, types.ts
docs/plans/v4-overhaul.md (plan + status), step1-contract.md;  docs/mockups/v7/ (design source);  docs/explanations/rag-pipeline.md
```

# CLAUDE.md

Guidance for Claude Code in this repo. Project: a personal portfolio for **Rithvik Praveen Kumar** at [rithvik.ai](https://rithvik.ai) — a showcase plus a playground for live inline editing and an AI chatbot.

> **The overhaul is live on `dev`** (v7 design; Steps 0–2 done, tags `step0-done` / `step1-done` / `step2-done`). `/` serves the v7 site; `main`/production still runs the old site until "merge to main". Plan + status: `docs/plans/v4-overhaul.md` (next: Step 3 features). Design source of truth: `docs/mockups/v7/` (rules `CONTRACT.md`); porting pattern: `designs/PORTING.md`; shared interfaces: `docs/plans/step1-contract.md`.

## Stack

- **Next.js 16** (App Router), React 19, TypeScript; plain global CSS per component/design (no Tailwind classes in use)
- **Supabase** (Postgres + Auth) — `@supabase/ssr` for cookie sessions, `@supabase/supabase-js` for the server admin client. Auth is **passwordless OTP** (email code + magic link); the password column is unused by the UI.
- **Resend** — two distinct paths: (1) custom SMTP for Supabase Auth emails (`auth@rithvik.ai`); (2) the contact composer POSTs directly to the **Resend HTTP API** (`fetch` to `https://api.resend.com/emails`, no SDK) from `contact@rithvik.ai`. Verified domain `rithvik.ai` covers both.
- **Motion** (`motion/react`) for animation
- **WebGL**: one hand-rolled shader runtime (`lib/shader/`), no 3D library, with **one scoped exception: three.js (`three`, pinned) for the Corsa look only** (`designs/corsa/scene.ts`): dynamically imported while Corsa is active and not calm, one renderer, fully disposed (geometries, materials, render targets, `forceContextLoss`) on switch / performance mode. Corsa has no `meta.shader`, so the shared runtime is never mounted beside it. Its model `public/v7/corsa/sp3.glb` is "Daytona SP3" by supercarmodels (Sketchfab), CC BY 4.0, badges/logos/plate stripped, meshopt-compressed (credit in the hero, `SITE_CREDITS`, `public/v7/corsa/LICENSE.txt`)
- **Excalidraw** (`@excalidraw/excalidraw`, pinned exact, 0.18.1) is the Play window's Artboard (`components/site/play/Artboard.tsx`), a lazy chunk (~400 KB gz) loaded only when that tab opens. Its fonts are self-hosted: the `postinstall` script copies `node_modules/@excalidraw/excalidraw/dist/prod/fonts` to `public/excalidraw/fonts` (gitignored) and `Artboard.tsx` sets `window.EXCALIDRAW_ASSET_PATH = "/excalidraw/"`. Excalidraw also appends an esm.sh fallback to every font source and Chrome reports each blocked one as a CSP violation, so `Artboard.tsx` drops that source from `FontFace` instead of allow-listing esm.sh. Its keys (T, /, ?, Esc, letters) belong to the board: global shortcuts skip targets inside `.excalidraw`. Drawings live in `localStorage[rithvik-artboard]`.
- **Darkroom** (Play toy, `components/site/play/Darkroom.tsx` + `darkroom.css`, effects in `lib/darkroom/`): a constellation of 29 original canvas-2D image effects (print / pixel / line / glitch / camera) applied to the portrait or the visitor's own file (never uploaded). Effects are pure `Frame -> Frame` functions (`fx-*.ts`, one `Effect` each with 1-3 params, tags, a description); `engine.ts` runs a stack with an LRU of per-prefix results; `client.ts` runs it in a module worker (`worker.ts`; main-thread fallback), one job in flight, newest edit wins; animated effects (`animated: true`: VHS, Matrix Rain, Glitch, Noise Field, Night Vision) tick at ~15fps only while visible and are a still under `html.lite`/reduced motion. `layout.ts` places the dots (classical MDS over tag-cosine distance, pulled to family centres, then pushed apart; deterministic) and computes nearest neighbours and search. Add an effect = one object in an `fx-*.ts` array; `npm`-less test: `node --experimental-strip-types --test lib/darkroom/darkroom.test.ts`. `/lab/darkroom` renders the contact sheet of every effect.
- **OpenAI REST via `fetch`, no SDK** (`lib/openai.ts` streams chat via SSE; embeddings/HyDE/captioning/suggestions call the API directly) — `gpt-4o-mini` for chat, HyDE, image captioning; `text-embedding-3-small` for embeddings (`app/api/chat`). DeepSeek was tried and rolled back (it ignored grounding rules; `gpt-4o-mini` follows them reliably).
- **unpdf** for serverless PDF text extraction (replaced `pdf-parse@2`, which crashed on Vercel with `DOMMatrix is not defined`; `pdf-parse` must stay out of `package.json`)
- Deployed on **Vercel**: `dev` → preview, `main` → production. **The apex `rithvik.ai` is the serving host and `www` 307s to it** — a Vercel domain setting, not code. `siteUrl` in `app/(v7)/layout.tsx` (→ `metadataBase` + `alternates.canonical`) must keep pointing at the apex to match. It was the other way round once, and Google ended up caching the favicon under `www` while indexing the apex, which is why search results showed a blank globe. Don't "fix" `siteUrl` to `www`.
- **Performance**: v7 pages render per request (design cookie) but every DB read is cached (`getContent`, `getPalettes`, 60s), so Supabase stays off the hot path; overlays, designs and admin chrome are lazy chunks; one WebGL context with adaptive resolution; 45–60fps target, performance mode (`html.lite`) for low-power machines.

- **Security headers** (`next.config.ts` `headers()`): static CSP + nosniff/Referrer-Policy/X-Frame-Options/Permissions-Policy/HSTS. `script-src` keeps `'unsafe-inline'` on purpose: per-request nonces would force every page dynamic and kill ISR, and Next's inline hydration scripts have no stable hash. Previews also allow `vercel.live`. `script-src` also has `'wasm-unsafe-eval'` (wasm compile only, no JS eval) for Corsa's meshopt decoder. A new third-party host (fonts, images, embeds) needs a CSP entry or it is blocked. No `'unsafe-eval'`: Excalidraw's SVG-export font subsetting (wasm + `Function()`) is refused, logs one CSP report, and falls back to embedding the whole font, which is the intended trade.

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

## Architecture

### Page composition (v7)

Three root layouts via route groups, no top-level `app/layout.tsx` (crossing groups is a full document load):
- `app/(v7)/` — the site: `/` and `/work/[slug]` (a deep link = the full site with that case sheet open). Layout sets `<html data-design data-theme>` from the `rithvik-design` cookie, injects palette tokens (`ThemeStyleInjector`), runs the pre-paint `BOOT_SCRIPT`, and mounts `EditModeProvider` + lazy `EditModeOverlays`. SEO metadata lives here.
- `app/(plain)/` — `/buffett` (below).
- `app/(lab)/` — `/lab/<stream>` component harnesses (noindex, unlinked).

`components/site/SitePage.tsx` renders every v7 page: `getContent()` + `getPalettes()` + `getLook()` (cookie or `?theme=`) → `SiteProvider` → `DesignProvider` → `ActiveDesign` → the design component, plus the `Switcher`. **Pages are per-request** (they read the cookie), so there is no page ISR; instead the reads are cached: `getContent()` is `unstable_cache` 60s tagged `v7-content` (admin actions call `updateTag(CONTENT_TAG)` so saves show at once) and `getPalettes()` 60s.

- **Content** (`lib/content/`): `Content` = the mockup's `C` shape; `map.ts` `toContent()` (tested) maps DB rows, falling back per field to `fixture.ts`. DB: v7 columns on `projects`/`experience`/`education` + `site_content` keys `v7.*` (status, line, thesis, about, now, places, stack, faq, numbers) + `profile.work_authorization`. `v7.*` keys are NOT embedded (skipped in backfill) until Step 3 adds proper text builders.
- **Designs** (`lib/designs/registry.ts` + `designs/<id>/`): nine designs (Nimbus, Stipple, Glyph, Prism, Mercury, Thermal, Starlight, Tracker, Foil) plus `MORE_DESIGNS` in `lib/designs/more.ts` (Flux, Lucid, Clay, Lumen, Blueprint, Corsa, Flinqué, Chladni, Cloud Chamber, Core Memory, Photoelastic), lazy-loaded. **One shared page** (`components/site/layout/SiteLayout`: sticky header, hero, sections in `SECTIONS` order, mini footer); each design is a **skin** (`lib/designs/skin.ts`: labels, section classes, body overrides, `Title`, `SectionOrnament`, `NameFx`, `PortraitFx`, `ExperienceConnector`, `EducationObject`, `projectArt`) + `<id>.css` scoped under `[data-design="<id>"]` + optional `motion.ts` and shader. **Classic** (`designs/classic/`) is the reference skin with no overrides; it renders every legacy palette and is the first-visit default (GitHub Light). New design → `designs/PORTING.md`. The knowledge-graph section is gone from every look (code kept in `components/site/graph`).
- **Switching** (`components/site/DesignProvider.tsx`, `useDesign()`): cookie + localStorage, no flash on reload, a view-transition sweep that grows out of the look picker (the visible `.sw-origin`: the idle pill, or the stripe capsule while open; the picker is its own transition layer, `view-transition-name: v7-dial`, so it stays live during the sweep). **Switching never locks**: the newest switch wins (a stale load bails, the running sweep is skipped). Chrome hit-tests every event to `<html>` during a view transition, so the picker's own picks skip the sweep (and its outside-tap check places `<html>` events by geometry), `T` cycles Classic + the nine designs, `?theme=` deep links, `data-theme-go` hooks, toast with Undo.
- **Shared components** (`components/site/`): `SiteProvider` (`useSite()`: content, overlays, toasts, `html.lite`; wires `data-case/compose/resume/agent/play/copy` clicks), lazy overlays (`CaseSheet`, `ComposerWindow`, `ResumeWindow`, `PlayWindow`, `AgentDock`, `Toasts`), `tether/Tether` (the hero portrait: a square figure, the photo centred, GitHub / LinkedIn / Email / Resume orbiting it as the same connected cloud as Contact (`layout/ContactCloud` with the photo as its `hub`, `layout/cloud.ts` tested: never over the face, spokes to the photo's rim); geometry in `tether/geometry.ts`, which Prism's prism and Corsa's tach read; **the photo is never filtered by default; a per-look effect applies only while the visitor toggles it by clicking** (`PortraitFx` → `kinetic/PhotoFx`, a separate layer over the untouched photo)), `mark/Mark` (ouroboros), `graph/KnowledgeGraph` (`lib/graph/kg.ts`, tested), `Glyph` (`Icon`/`Logo` from `lib/assets`), `Clock`, `ShaderCanvas`.
- **Shader runtime** (`lib/shader/`): ONE WebGL context for the page (a switch swaps programs), shared GLSL head, per-design `setUniform` API (`uniforms` prop / `useShaderUniforms()`), adaptive resolution, pause off-screen/hidden, a single still frame under `html.lite` or reduced motion, fps watchdog that offers performance mode once. Uniform arrays (`uniform vec4 u_a[40]`, set by base name with a flat array) and `onDemand: true` on a spec (no time term: draw one frame per uniform change, so a still page costs nothing). No design may create a second context or a 2D canvas for effects. The one exception outside the designs is the voice UI's blob canvas (`components/site/agent/blob.ts`): a single small WebGL2 context, created on first use (settings card or voice mode), shared by every live blob, and released after 15 s with none on screen. It is never created on page load.
- **Performance mode** = the `html.lite` class (single source of truth; the performance switch in the look picker, a `role=switch`, restored pre-paint from `localStorage[rithvik-lite]`). Designs must render a designed still under it.
- **Edit mode on v7**: the site has no visible login button — `rithvik.ai/?edit` opens the login panel (or edit mode if the tab is signed in). Edit chrome CSS: `components/EditMode.css` (old tokens mapped from `--ui-*`). Editing the v7 content fields is Step 3.

### Buffett mode (`/buffett`)

A bare-HTML homage to berkshirehathaway.com, linked as **For Warren Buffett** from Classic's footer. Own root layout `app/(plain)/layout.tsx` (own `<html>`/`<body>`, inline styling, no providers/theme/JS). `app/(plain)/buffett/page.tsx` is a server component reading the same Supabase data, filtered `published = true` like every public read. Internal `/` links are plain `<a>` (full nav across the layout boundary), so the file disables `@next/next/no-html-link-for-pages` file-wide.

### Palette themes (`lib/themes.ts`, `components/ThemeStyleInjector.tsx`)

Legacy palettes are rows in the `themes` table (`tokens` JSONB: `bg, bg-soft, text, muted, accent, accent-glow, green`). `ThemeStyleInjector` emits `:root[data-theme="<slug>"]{…}` for every row (slugs + values validated against an allowlist before injection). On v7 a palette renders **Classic**, which maps the 7 tokens onto the shared `--ui-*` / `--pt-*` / `--kg-*` tokens so overlays follow the palette. Classic lifts `--muted` per slug where a palette failed 4.5:1 — **a palette added later must pass 4.5:1 on its own** (or add a line in `designs/classic/classic.css`). The look picker (`components/site/switcher/`; strip index, pitch fit and chip placement in `strip.ts`, tested) sits bottom-left in one fixed dark finish (no backdrop-filter, no rAF, no springs). Idle it is a pill wearing the current look (its ground, ink, accent + second dots, and the name in `meta.cardFont`). Hovering it (a mouse) or tapping it puts a capsule in its place: status lamp | two-tone stripes, designs then palettes with tiny group labels | performance switch (`html.lite`). Skimming the stripes names the look in a peek chip and release picks it; the strip never scrolls (its pitch shrinks to fit). The list follows `entries` (designs then palettes), never a hardcoded set. Picks call `setDesign(id, undefined, { instant: true, silent: true })`: no sweep and no toast, which would fire on every pick and freeze the picker. A mouse that moves away folds it back after a 450ms grace (never mid-skim, never while the keyboard is in it); an outside tap, tabbing away or Esc folds it too.

### Inline editing (passwordless OTP)

- `EditModeProvider` (client) owns `isEditing`, `panelOpen`, the Supabase session, and the OTP flow.
- **Passwordless login**: enter email → Supabase emails a numeric code AND a magic link (one token, two paths). Enter the code in the panel for same-tab auth, or click the link for a fresh tab.
- **Resend SMTP** sends from `auth@rithvik.ai` (SPF/DKIM/return-path DNS on Vercel); the built-in mailer is bypassed. The Magic Link **email template is customized** to render both `{{ .Token }}` and `{{ .ConfirmationURL }}` — the default omits the token, leaving the code path empty.
- **OTP length** is whatever Supabase generates (default 8 in newer projects); the panel input accepts 6–10 digits.
- **Session policy**: per-tab via `sessionStorage[rithvik-tab-auth]`; closing the tab clears it. "Exit editing" only leaves edit mode (`logout` in `EditModeProvider`): the Supabase session stays, so `?edit` or the header button gets back in without a new code, until the tab closes or the 5-hour limit (`ADMIN_SESSION_MS`, `lib/admin-tab.ts`) runs out and a real sign-out runs. The cookie is shared by every tab, so on a shared machine that is a live admin session until then. The browser client is lazy-loaded (`import()` in `EditModeProvider`) only when a login starts or the tab is already authed, so visitors never download it. Public reads filter `published = true`; edit mode loads drafts through `listAllProjects`/`listAllExperience` (admin-only).
- **Allow-list**: two layers. `NEXT_PUBLIC_ADMIN_EMAIL` is checked client-side before the Supabase call — instant feedback + avoids burning the OTP rate limit. The one that actually enforces anything is `requireAuth()`, which compares the session email against server-only `ADMIN_EMAIL` (falling back to the `NEXT_PUBLIC_` one) and **fails closed if neither is set**. A Supabase session only proves *someone* signed in to the project, not that Rithvik did — never treat "has a session" as "is admin".
- **Magic-link landing**: callback redirects to `/?auth=ok`; `EditModeProvider` detects the marker on mount, pre-arms `tabAuth`, flips `isEditing`, strips the param via `history.replaceState` (without the marker the in-tab SDK fires `INITIAL_SESSION`, which the per-tab policy filters out, leaving the new tab unauthenticated).
- Components: `InlineLoginPanel` (top-right two-step card), `EditBar` (bottom "Exit editing"), `EditableText` (contentEditable, saves on blur, Esc reverts, Enter blurs unless multiline), `EditableTagList` (chip editor).
- Server actions in `app/admin/actions.ts` (`create/update/deleteProject`, same for Experience, `updateEducation`, `upsertSiteContent`, `updateGlobeMarkers`) all call `requireAuth()` + `revalidatePath("/")`.
- Callback `app/auth/callback/route.ts` exchanges the PKCE code for a session, redirects to `/?auth=ok` or `/?auth_error=…`.

### Email composer (`components/site/overlays/ComposerWindow.tsx`, `app/api/contact/route.ts`, `lib/sanitize-html.ts`)

Visitors email Rithvik from a draggable, non-modal floating window (`components/site/windows/Window.tsx`; full-screen sheet ≤640px), opened by any `data-compose` hook. The body is a plain textarea converted to escaped `<p>`/`<br>` HTML; the payload is `{ from, subject, bodyHtml, honeypot }`.

- **`lib/sanitize-html.ts`** — allowlist sanitizer (`sanitizeEmailHtml`, `htmlToText`). Reconstructs each kept tag from scratch so raw attributes (`onclick`/`style`/`javascript:`) never survive; drops `<script>`/`<style>` entirely. Allowlist: `b, strong, i, em, u, s, strike, ul, ol, li, p, br, a[safe href]`. Unit-tested via `node:test` (`node --experimental-strip-types --test lib/sanitize-html.test.ts`), which needed `allowImportingTsExtensions: true` in `tsconfig.json` (valid under `noEmit`).
- **`app/api/contact/route.ts`** — POST handler. **Honeypot**: hidden field filled → fake 200, dropped. Validates email/subject/body, **re-sanitizes body server-side** (server is the gate). **Rate limit**: 3 sends/hr per IP (IPv6 /64) + 50/hr global via `lib/rate-limit.ts` → `rate_limit_hit` RPC (atomic, fails closed); `contact_submissions` stays the send log. Sends via Resend HTTP API (`fetch`) from `CONTACT_FROM` to `CONTACT_TO`, visitor address in `reply_to` only (never `from` — SPF/DKIM). Sender display name HTML-escaped before header interpolation. Logs each send.
- **Owner-only context footer** — `lib/contact-context.ts` (pure, tested) appends a "Context" block to the email that goes to `CONTACT_TO` only: source (RAG agent draft / contact composer), page URL + design, `https://<origin>/admin/chats/<agent session id>` (only when the posted `agentSessionId` is a uuid that exists in `agent_sessions`), visitor geo (Vercel headers), user agent, referrer, time. Everything is escaped; page and referrer are plain text, never links. `openComposer(subject, body, { agentSessionId })` carries the id from `draft_email` / `/contact`. `contact_submissions.agent_session_id` needs `supabase/contact_agent_session_migration.sql`; the route retries the insert without it until applied. The footer sits in the email body, so a reply quotes it: it says "delete before replying".
- **No CC to sender** — `/api/contact` sets `reply_to: sender` only. It used to `cc: [sender]`, but `from` is unverified visitor input, so cc'ing it made the route a small open relay. Don't reinstate the CC without verifying the address first.

**DB:** `contact_submissions` table (id, created_at, ip, from_email, subject, status) — service-role only, RLS enabled with no anon policies. Migration: `supabase/contact_submissions_migration.sql`.

**Env (server-only):** `RESEND_API_KEY`, `CONTACT_FROM`, `CONTACT_TO`.

### Agent + RAG (`components/site/agent/*`, `overlays/AgentDock.tsx`, `lib/agent/*`, `app/api/chat/route.ts`)

A Claude Code-style agent docked bottom-centre on every design (⌘K or `/` to summon): `❯` prompt, slash commands (`lib/agent/commands.ts`: `/help /resume /projects /experience /contact /theme /now /clear /export /history /fullscreen /quit`), `⏺ Search(site, "q")` tool rows, streamed answers, a status line (`⚠ rate limited · retry in Xm` from `Retry-After`), Esc interrupts (AbortController) then closes, ↑/↓ history. **Wingsuit on (the default) is the visitor's yes**: whatever RAG calls in typed chat runs at once, like voice; the only buttons under an answer are links that leave the site (`GitHub ↗`), plus the things that always wait for a click: a meeting request, clearing the artboard, exports. With Wingsuit off, what RAG proposes itself becomes buttons (`offer()`, `capOffers` in `lib/agent/offers.ts`: deduped, max 4, `flushOffers()` adds the row, `press()` runs one) and only typed commands act. `request_meeting` is a `Send meeting request` button that lists exactly what will be sent and disables after one click. Typed slash commands (`/theme`, `/compose`, …) still act immediately, with `u Undo` for design/palette switches. The dock blurs its input before opening an overlay — overlays restore focus on close, and the input's `onFocus` would reopen the agent over them. History sent to the server = real turns only. `SecondaryContextPanel` (uploaded docs, re-embed, temperature) is edit-mode only.

**Extras**: edit-mode slash commands `/embed`, `/temp <0-1.2>`, `/docs`, `/resume sync` (`ADMIN_COMMANDS` in `lib/agent/commands.ts`, never in `COMMANDS` so visitors don't see them; runner `components/site/agent/adminCommands.ts`, gated by a module flag `AgentDock` sets from `isEditing`; the server actions re-check auth). Starter chips answer instantly from `Content` (`lib/agent/starters.ts`, no API call). Selecting page text shows an "Ask" chip (`components/site/AskSelection.tsx`, Alt+A, Esc) that opens the agent with `Explain: "<quote>"`. Every design carries the anchor ids `top, work, experience, about, play, questions, contact` + `project-<slug>`/`experience-<slug>` (`npm run check:anchors`). Golden eval: `npm run eval -- --base http://localhost:3000 [--model <id>] [--rotate-ip]` runs `evals/agent.jsonl` (40 cases) and writes `evals/results/`.

> Deep dives: `docs/explanations/rag-pipeline.md` (retrieval), `docs/plans/feat-agentic-actions.md` (actions + the calibration data behind the thresholds). This is the quick reference.

**Controls**: suggestion chips **fill the input, never send**; actions run at once while Wingsuit is on (see above). `SimpleMarkdown` returns React elements (never `dangerouslySetInnerHTML`) and renders only http/https/mailto links. Transcript export via `/export`, or the header **Copy chat** / **Download chat** buttons (`rag-chat-<YYYY-MM-DD-HHmm>.md`): `lib/transcript.ts` (pure, tested) renders every panel row (prompts, rewrite/search rows, tool calls, offered action buttons with whether each was clicked, answers, footnote sources, suggestions, notes) with timestamps under a header (site, date, session id, model, design, tokens). Rows are stamped with `at` in `useAgent.add`.

**RAG** is the agent's name ("Rithvik Augmented Generation"; header `✻ RAG`). The prompt is an auto-growing `<textarea>` (1-6 rows): Enter sends, Shift+Enter is a newline, and ↑/↓ walk history only when the caret is on the first/last line. **Diagnostics**: `/usage` shows this visitor's hourly window, session tokens, last-turn timings, model and cache header; `/api/chat` returns `X-RateLimit-Limit/Remaining/Reset` (reset = epoch seconds, from one count query after the hit in `lib/rate-limit.ts`; no migration) and `GET /api/chat/usage` reads the window without spending a turn. The status line (`statusSegments`, `lib/agent/status.ts`) is `● ready · 21/30 left · resets in 23m · voice 3/3 · 12.4k tok · ? for shortcuts`, plus `● cached` after a cached answer and `no limits (admin)` for the owner (unknown pieces hidden; `.s-*` classes drop pieces as the panel narrows); while busy it is `<spinner> Thinking… 1.9s · esc to interrupt`. `Overlays` mounts inside `DesignProvider` (SitePage passes `overlays={null}` to SiteProvider): rendered outside it the agent could not see the design, so `/theme` and `switch_design` failed.

**Tools** (`lib/agent/tools.ts`, OpenAI function calling): `open_project(slug)`, `show_section(id)`, `open_resume()`, `open_recruiter_mode()`, `start_game(id)`, `switch_design(id)`, `arrange_window(...)`, `draft_email(subject, body)`, `render_artifact(...)`, `read_code(repo, path)`, `remember_visitor(...)`, `request_meeting(...)`, `local_time(place)`, plus the calendar tools `check_availability` / `suggest_times` (`lib/calendar/tools.ts`). Enums come from content/registry/palettes each turn; `validateToolCall` drops any unknown name or malformed JSON, `draft_email` strips URLs + control chars, `local_time`, `read_code`, `remember_visitor` and the calendar tools run on the server (`result` in the frame). Tool calls run at once by voice and in typed chat while Wingsuit is on; a meeting request always waits for a click. ≤2 side effects per step (`MAX_SIDE_EFFECTS`), ≤4 steps per turn, plus up to 2 that only read code (`MAX_STEPS`, `READ_STEPS`, the last one with no tools so the turn always ends in an answer); each step's tool results go back to the model, so "show me X, then help me email him" becomes open_project → draft_email. **No tool takes or returns a URL.** `draft_email` opens `openComposer(subject, body)` prefilled; it never sends.

**Bot actions** (`lib/chat-actions.ts`, `lib/action-links.ts`) — the **fallback when the model called no tool** (kept because they also offer GitHub/demo links, which no tool does). Max 2 per turn, never automatic. With Wingsuit on only the external links are shown; with it off, all of them, beside the tool ones (deduped, 4 total).
- **Derived deterministically from retrieval metadata: no model, no extra LLM call.** `match_primary` returns `source_table`/`metadata`/`similarity`; `source_table` → anchor, `metadata.slug` → DB row.
- **The model never supplies a URL.** Actions name a record; `action-links.ts` resolves it from published rows and `safeUrl()` permits only `http(s)`; scroll targets must match `/^[a-zA-Z0-9_-]+$/`. A model-authored link behind a button is a phishing vector, and secondary documents are a prompt-injection surface.
- **Gate on a SEPARATE bare-question retrieval, never the HyDE embedding.** HyDE writes a Rithvik-flavoured hypothetical for *any* input, so off-topic questions land inside the corpus — "who won the world cup?" scores 0.732 with HyDE, 0.099 without. `ACTION_SIMILARITY_FLOOR` applies to the bare-question score; the HyDE chunks still choose *what* to point at, so the button matches what the answer discussed. Also suppressed behind a refusal (`isDeclineAnswer`).
- Scroll targets map to the standard anchors (`#about`, `#experience-<slug>`, `#project-<slug>`, …).

**Citations + highlight**: retrieved records are numbered `[n]` in the prompt; the `sources` frame carries a server-derived `anchor` (`anchorFor`, `lib/agent/highlight.ts`). **The page never scrolls by itself after an answer.** Only a footnote click (the visitor's own action) scrolls to `block: center` with a fading `--ui-accent` ring (`.agent-hl`, `components/site/agent/highlight.ts`).

**Page context** (`lib/agent/context.ts`): each request carries `{design, section (landmark nearest the viewport centre), caseSlug, selection ≤500}`; the server keeps only values that name something real and quotes the selection as untrusted data.

**Two pgvector stores**, both **HNSW** (NOT IVFFlat — it under-retrieved with `lists` ≫ rows):
- `primary_embeddings` — one row per `projects`/`experience`/`education`/`site_content` record, auto-upserted on inline edit inside `safeEmbed` (save first, embed second). `syncPrimary` respects `published`; `site_content` has no such column and always embeds. Chunk text is statement-form prose with a name anchor ("Rithvik Praveen Kumar studies at Purdue…"); dotted keys map to readable phrases.
- `secondary_embeddings` — uploaded files (PDF `unpdf`, DOCX `mammoth`, text UTF-8, images captioned). Per-file cap 200 chunks, 20 MB. **The only place `chunkText` runs** — primary rows are already chunk-sized. Uploads (these and the resume PDF) go browser → one-time signed upload URL → private bucket, then a server action processes the stored object by path (`secondaryUploadUrl` + `processSecondaryUpload`, `resumeUploadUrl` + `uploadResume(path)`; browser helper `lib/storage-upload.ts`), like the music upload: a FormData server action dies at Next's 1 MB body limit (Vercel's is 4.5 MB).
  - **Writes never delete first.** `reembedSecondaryDocuments` upserts on `(document_id, chunk_index)` then trims the tail. The old delete-then-insert order left a window with zero embeddings; a timeout inside it lost the document permanently.
  - Embedding is **batched** (`embedTexts`, 64/request) — that is what keeps a re-chunk inside the serverless timeout. There is no `maxDuration` in the repo.

`app/api/chat/route.ts` per turn:
0. **Guard rails before any spend** — malformed JSON → 400; `message` ≤500 chars; client `messages` filtered and clamped to 5 turns × 2000 chars (history enters the system prompt *and* replays as real turns, so uncapped it is both a cost amplifier and a way to forge an assistant turn); then 30/hr per IP (IPv6 /64, `CHAT_PER_KEY` in `lib/agent-limit.ts`) + 600/hr global via `lib/rate-limit.ts` → `rate_limit_hit` RPC, recorded atomically *before* the work so bursts and failures both count (a refused request is not recorded, so a blocked window still reopens); the signed-in admin is exempt (`agentLimit`); limiter error → 503 (fails closed). The 429 carries `Retry-After`; a global-cap 429 (`scope: "global"`) says the chat is busy and carries the visitor's real window, not "0 left".
1. **Rewrite** (history only) — `AUX_MODEL` turns a follow-up into a standalone question (`lib/agent/rewrite.ts`) before HyDE, retrieval and gating; shown as `⏺ Rewrite(…)`.
2. **HyDE** + **one batched embedding** (hyde vector + bare-question gate vector), then `match_primary` (5) + `match_secondary` (6) + the bare gate in parallel. Retrieval failing degrades to profile-only, never a 500.
3. **Grounding** — the whole published profile (`renderProfile(getContent())`, `lib/agent/profile.ts`) **and the whole live resume** (`getResumeText()` in `lib/resume/sync.ts`: the current synced Google Doc text, cached 5 min, dropped by each sync) go in the system prompt **every turn**, chat and voice alike; retrieval adds numbered records (uploaded docs are only reachable this way). The resume is no longer embedded as a secondary document. `scrubPrivate` removes phone numbers and graduation dates from both; the prompt forbids them too. TIER 1/2 rules unchanged; partial answers allowed. Empty-context guard now only fires if the profile is empty AND retrieval found nothing.
4. **Steps** — up to 3 streamed completions on `CHAT_MODEL` with tools; text and validated tool frames stream as they happen. `req.signal` aborts every upstream call.
5. `done`, then suggestions + fallback actions + `usage.total_tokens` in the trailer.

**Answer cache** (`lib/agent/cache.ts` pure + `cache-db.ts`, table `agent_cache`, 7 days, cosine ≥ 0.95): a hit replays a stored first-turn stream. `cacheable()` refuses the owner, evals (unless `x-eval-cache: on`), any history, a selection, an open case sheet, a remembered visitor (their name is in the prompt), typed commands, and pronoun/time-relative wording (`it/that/they/current/today/…`); a cacheable turn's prompt leaves the scrolled-to section out. The key's `contentHash` covers content, resume sha, uploaded docs, model, the deployed commit (`VERCEL_GIT_COMMIT_SHA`, since the prompt lives in code) and the look in use. Turns with any tool call are never stored. NUL is stripped from streamed and replayed text (it delimits frames).

**Models** (`lib/openai.ts`, fetch, no SDK): `CHAT_MODEL` (default `gpt-4o-mini`) answers and calls tools; `AUX_MODEL` (default `gpt-5.4-nano`, `reasoning_effort: "none"`) does rewrite, HyDE and suggestions. `chatBody()` handles both families: reasoning models (gpt-5*, o*) get `max_completion_tokens` + `reasoning_effort` and never `temperature`. With `EVAL_TOKEN` set, a matching `x-eval-token` lets `x-eval-model` pick the answer model per request (the eval uses it); otherwise both headers are ignored.

**Suggestions are verified, not just generated.** A candidate is written against the context for the *current* question (C1) but answered against a **fresh retrieval** (C2), and the model also invents plausible-adjacent questions nothing in the corpus answers. Both dead-end into the canned refusal, which is worse than showing nothing. Three deterministic gates, no judge model:
0. **Freshness** — drops repeats of anything asked or offered in the last two turns. Lexical (Jaccard) **and** cosine (`REDUNDANT_COSINE`), unioned: neither alone works, because a reworded question can share no vocabulary with the original. Asked-question vectors ride the same batched `embedTexts` call as gate 2.
1. **Evidence** — the model must quote the span answering it, verified present in C1 by `containsGrounding()` (6-word shingles, because models paraphrase even when told to quote verbatim).
2. **Retrieval** — embed the candidate, run the same `match_*` the answer will run, confirm the evidence comes back (or is in the always-present profile).

Generated **after** the answer and given the answer text — generating blind was why it kept offering questions the answer had just covered. Costs nothing visible, since the `done` frame has already unlocked the prompt. Watch `[rag] suggestions: N proposed -> N lex-fresh -> N grounded -> N sem-fresh -> N retrievable -> N shown` if chips stop appearing. **Tuning is latency-bound**: each candidate costs a question *and* a quote, and the call must finish inside the answer's stream — 8 candidates with long quotes took a turn from 2.4s to 6.3s. Returns `[]` on any failure; a suggestions problem must never affect the answer.

**Stream wire format v2** (`lib/suggestion-protocol.ts`, shared by route + panel + `evals/lib.mjs`): `text/plain` where answer text streams raw and events are NUL-delimited JSON frames between text runs: `rewrite{q}` → `search{q,n,top[{src,score}]}` → `sources{items[{n,label,anchor?}]}` → (text | `tool{id,name,args,result?}`)* → `done` (answer finished: unlocks the prompt before chips) → `trailer{suggestions,actions,usage}`. **The route emits every frame, never the model.** `parseFrames()` withholds a partially-arrived frame and keeps part indices stable as the stream grows; `splitStream()` collapses to answer + trailer.

Secondary originals live in the private `secondary` Storage bucket. RLS denies anon on all three RAG tables; the route reaches them via `adminClient()`.

Env (`.env.local`, see `.env.local.example`): `OPENAI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_ADMIN_EMAIL`, `ADMIN_EMAIL` (server-only; the one `requireAuth()` enforces — falls back to the `NEXT_PUBLIC_` one, fails closed if both are unset). `DEEPSEEK_API_KEY` is dead code. Composer adds `RESEND_API_KEY`, `CONTACT_FROM`, `CONTACT_TO`.

**One-time setup:** apply `supabase/rag_pipeline_migration.sql`, then edit mode → "Re-embed all primary content". **Cost** ~5k answer tokens/turn with the full profile (~$0.001 on gpt-4o-mini).

### Voice upgrade package (Dec 2026)

Eight features on top of voice mode (GPT-Live). Plan: the "Implementation plan" tab of the wow-factor proposals doc.
- **Foundations** (`components/site/agent/live.ts`): `think` / `comment` / `say` append events with per-session budgets (thinking 60, commentary 6, instructions 40), `waitSpoken` speech-done detection (`lib/voice-say.ts`), `onLive` event bus, `liveId()`. The page feed (`pageFeed.ts`) sends allow-listed ids only. Tool budgets per conversation are keyed by a server-minted live id (`lib/agent/voice-budget.ts`, buckets `live-lid`, `vt-*`, `vt-burst` on `rate_limit_hits`; a bucket must always use the same window). `forget_me` is never budgeted.
- **Narration**: one sequencer (`lib/agent/sequencer.ts`) and driver (`narrate.ts`) shared by tours, code walks and whiteboard sketches.
- **Sound effects**: Web Audio earcons for RAG's own actions only (`lib/sfx.ts`, `components/site/agent/sfx.ts`), mute in `localStorage[rithvik-sfx]`, `/sound`.
- **Wingsuit** (RAG works the whole page, by typing or voice; `lib/wingsuit/` pure + tested, `components/site/wingsuit/` DOM):
  - **Map** (`scan.ts`, `map.ts`): every control is read from its role, label and state when it is needed (a few ms), named `area.label` (`play.volume`). No selectors and no list to maintain: **a new control works if it has an accessible label**. `data-wing="ask"` makes one visitor-only, `"free"` lets RAG press a form's submit, `"off"` hides it. Submit buttons, file/password fields, sign-in and links that leave the page are visitor-only by default (`theirs`); a field's text is never sent, only filled/empty.
  - **Request → steps**: typed and spoken requests meet in `agent/requests.ts` (`read()` the words, `carryOut()` them), which hands them to `run.ts` `fly()`: `reflex.ts` handles plain ones with no model; the rest go to `/api/wingsuit` (`gpt-6-luna`, no reasoning, `WINGSUIT_MODEL` overrides), which streams one-line steps (`steps.ts`) that run as they arrive. `again` = look at the page again, then plan the rest; `none` = the chat answers. Voice and chat reach it through the `use_site(goal)` tool, which the browser runs itself.
  - **Honest results**: every step and tool checks the page (`agent/outcome.ts`) and returns `Done…` or `Rejected: why`. Voice: `lib/agent/promise.ts` spots RAG agreeing to something it never handed over, and `liveRescue` does it from the visitor's own words; `planAhead` fetches the plan while they speak.
  - **Clone** (`flight.ts`, `pointer.ts`): one clock, places re-read every frame, a `Halt` stops everything at once (Esc, a new request, the target gone, the visitor using that window). Owner's rules: exactly the pointer's size, no glow, no leave/merge effect; the outline on the visitor's own cursor is the state (none off, solid ready, dashed working), shown only while the chat or voice is open. Page highlights live in the window they mark, or under the chat. `windows.ts` keeps windows RAG opened from covering each other.
  - `agent/cursor.ts` shows RAG's other tools (and walks) with the same clone. Eval: `npm run eval:wingsuit`.
  - **Stop** (`stop.ts` in both folders): one word ends everything, by voice or typed. GPT-Live sometimes never transcribes a word said over it, so a line RAG breaks off pauses the walk (`cutShort`) and its own "okay, stopping" counts (`agreedToStop`).
  - **One set of rules, typed or spoken** (`lib/wingsuit/request.ts` pure + tested, `components/site/agent/requests.ts`): never add a check to only one side.
    - **Undo**: one history (`past`) for Wingsuit's steps and every tool in `runTool`. A request is one entry; a new action that changes the page must call `past.add(how to take it back)`, or `past.stuck()` when there is no way back, so "undo" never reaches past it to something older. `past.next()` starts a request; its entry exists only once something changed. A toy hands back how to restore itself through `keep`, the third argument of `register` (`play/bus.ts`): a new toy control needs its case there or undo says it can't.
    - **Order**: page actions run one after another in the order asked (`inTurn` in `useAgent.ts`); a stop answers everything still queued with `DROPPED`, so no tool call is left waiting. Look switches are waited out before the page is read (`swept` in `scan.ts`): during the sweep every hit test lands on `<html>`.
    - **Corrections** ("no, I meant glyph") carry the last request, whichever side made it.
    - **Already done**: after `liveRescue`, a late hand-over is answered "Already done" only until the visitor says something more, and only if it worked.
    - **Walks**: typing over a playing walk pauses it, as talking does; a tool that would change the page under a playing walk is refused (`walkBusy`).
    - **Typed turns** (the "Ask" chip works while voice hides the prompt) are told to the voice session (`tellVoice`). **Planner down**: the chat answers with its own tools; the voice is told to use its own.
- **Walks: one engine** (`components/site/agent/walk.ts` over `narrate.ts`): tours, the resume walk, the code walk, whiteboard sketches and `show_each` (looks, projects or roles one by one, `lib/agent/show-each.ts`) are each a list of steps plus an `act`. The engine owns pacing (the next step waits for the line), pause / resume / next / back / stop (HUD, voice, typed word, Esc), one walk at a time, the clone resting on the active part, and the chat stepping aside. **A new kind of walk = a `startWalk({ kind, steps, act })` call; never write another driver.** Controls are `WalkNav` (in a window) or `WalkHud`. Voice refuses a hand-made loop of single actions and points at `show_each`.
- **Room for what is shown** (`components/site/agent/room.ts`): the docked chat floats to the spot that hides least of what RAG shows and docks again after; a chat the visitor placed is never moved.
- **Site control layer**: the `operate` tool (`lib/agent/controls.ts`, manifest `lib/agent/capabilities.ts`, Darkroom recipes `lib/darkroom/vibes.ts`) over the toy bus `components/site/play/bus.ts`. Immediate while Wingsuit is on (a button for what RAG proposes when it is off); clearing the artboard and exports are always buttons.
- **Tours** (`lib/agent/tour.ts`, `components/site/agent/tour.ts`; kinds quick/engineer/recruiter/full: `full` also shows RAG itself, pointing at its UI and running two live demos, a look switch and a Darkroom preset, that `tourDemos.ts` always undoes when the tour ends; targets in `lib/agent/tour-features.ts`), **co-pilot** remarks (`lib/agent/copilot.ts`, voice only, 3 per session), **code walk** (`show_code`, `CodeWindow`, `lib/code/highlight.ts`), **whiteboard architect** (`draw_diagram`: subject enum + label grounding in `lib/agent/diagram*.ts`, only Rithvik's work; `SITE_ARCH` in `site-facts.ts` is his to curate) and **X-ray** (`show_xray`, names models from server constants, `XRAY_NAMES` in `lib/agent/xray.ts`). `draw_diagram`, `show_xray`, `set_copilot` are voice-only (`LIVE_ONLY`).
- **Resume walk** (`show_resume`, voice and typed, budget class `resume`). `lib/agent/resume-walk.ts` (pure, tested) cuts the scrubbed resume text into numbered lines (`resumeLines`): the prompts carry those numbers (`app/api/voice/live`, `app/api/chat`), the server trims a step around withheld lines (`fitStep`) and checks every step against the same lines (`checkResumeSteps`: in range, at most 12 lines, never a withheld line, never a phone number / graduation date / GPA in `say`), and the page pairs lines with the blocks of the framed `/resume.html` (`alignLines`) to glow them (`overlays/resumeGlow.ts`, a ring drawn inside the frame through the style object) under `ResumeWalkBar` (caption, Prev / Next / Pause). Driver `components/site/agent/resumeWalk.ts`. With a PDF viewer instead of the HTML page the bar quotes the lines; on `/recruiter` (inline resume, no window) the page answers the tool call "Rejected" and RAG explains in words. Try it without voice at `/lab/windows`.
- **Memory** ("It remembers you"): `visitor_memory` table (`supabase/visitor_memory_migration.sql`, applied), recaps in `lib/track/recap.ts` + cron `/api/cron/visitor-recap`, never-store filters in `lib/track/memory.ts`, forget via `forget_me`, `/forget`, the status chip, `/privacy` and the admin page.
- **Repos** (`lib/agent/repos.ts`, `github.ts`): `read_code`, `show_code` and `draw_diagram` (`repo-<name>`) reach every PUBLIC repo of his GitHub user (list cached 1h; falls back to the repos projects link), each marked featured (linked from a project) or GitHub-only, never presented as a site project; visibility is re-checked on each repo's own metadata (fresh with a token) before any file, so private repos stay unreachable even with `GITHUB_TOKEN`.
- Set `GITHUB_TOKEN` in Vercel for code walk and the whiteboard (unauthenticated GitHub allows 60 requests/hour shared by everyone).

### Voices (GPT-Live only)

22 OpenAI voices (`lib/voice.ts` `VOICES`): **GPT-Live** speaks them in voice mode, `gpt-4o-mini-tts` reads typed answers aloud (`lib/tts.ts`). `tts` marks the ids the speech model accepts; the rest read aloud in `TTS_FALLBACK`. marin is the default, and any unknown saved pick falls back to it (`pickVoice`). ElevenLabs was tried in December 2026 and removed at the owner's request: don't bring it back.
- **Voice-mode stage** (`LiveStage.tsx`): the orb (`.vo-orb`, the CSS one the owner likes: keep it), the phase as a word, then **voice bars** (`VoiceBars.tsx`): one bar per fine band, mirrored about the centre, RAG in the accent colour, the visitor in grey, a ripple while thinking. The bars' frame loop is the only clock. It reads `livePhase` and `liveAudio`, holds "Speaking" / "Listening" through gaps under 600 ms, and writes `data-live` and `--v` (loudness, which the orb and the bar's glow swell with) on `.agent-bar`. Reduced motion and `html.lite` get a fixed shape. Try it without a session at `/lab/voice`.
- **Bars from real audio** (`lib/voice-audio.ts`, pure, tested): `readBands` turns an analyser's spectrum into a loudness and 12 log-spaced bands (90 Hz to 8 kHz), `lag` delays them by the context's output latency, `follow` smooths them (quick attack, slower release, each band against its own recent peak). Tuning lives in `TUNE`.
- **Settings card** (`VoiceSettings.tsx`): voices as rows with their notes, presentation filters, speed, switches. ▶ plays a stored clip, `public/voice-previews/<id>.mp3` (`previewUrl`, versioned by `PREVIEW_TEXT`), never `/api/speak`; bars follow it through the page-wide analyser in `speech.ts` (`speechAudio()`; if the context can't run, the clip plays and the bars rest). `scripts/voice-previews.ts` renders all 22 and keeps existing files unless given `--force`; re-run it when the line, a voice or the model changes (`lib/voice.test.ts` fails if a clip is missing).
- The raymarched voice blobs and the "living site" (the page breathing with RAG's voice, `u_voice`) were removed at the owner's request.
- **Read-aloud** (`/api/speak`, `lib/tts.ts` `synthesize`): the speech model has no speed setting, so the visitor's speed (slider × `BASE_RATE`) is applied with `playbackRate`. Usage is recorded in characters.
- **Voice mode** (`/api/voice/live`, `components/site/agent/live.ts`): trades the browser's WebRTC offer for GPT-Live's answer; prompts and tools come from `lib/agent/voice-session.ts`. A style or speed change is an appended instruction, a voice change a quick reconnect. The page ends a conversation itself; the server is the backstop for a page that vanished (`lib/voice-close.ts`): each session is noted in `rate_limit_hits` (bucket `live-open`, never through the RPC) and closed over OpenAI's control socket once older than 10.5 min, checked by the 5-minute `/api/health` ping (production) and at every voice start.

### Pixel dashboards (`/admin`, `/status`)

Approved mockup: `docs/mockups/pixel/index.html`. Everything except the recruiter, privacy, shared-chat and Buffett pages that is not the main site wears this one dark theme (`components/admin/admin.css`, all under `.dash`, element rules in `:where()` so the embedded agent window and replay player keep theirs).

- **Every figure is squares.** `lib/pixel.ts` (pure, tested) turns data into a string of tone digits (`columns`, `checkGrid`, `waffle`, `answerGrid`, `mapGrid`, `sigilCells`, `markCells`), so server components build figures; `components/admin/Px.tsx` paints one on a canvas (flip on change, tooltip by pointer or arrow keys). List rows use `Mini` (SVG) and `Bar` (CSS) from `ui.tsx`, never a canvas per row. New figure = a function in `lib/pixel.ts` + `<Px>`.
- **Three colours, always meaning something**: lime = live or good, orange = needs attention, teal = map only ("earlier" visits). Everything else is grey. Never a fourth.
- **Map** (`PixelMap.tsx`): 144 x 54 land bitmap (`lib/pixel-art.ts`), one solid square per place, no glow; trails run to West Lafayette on a second canvas so the land never changes. "Last 24 h" comes from `visitors.last_seen` (`placesSince`). `/status` marks countries at their centre only, no trails.
- **Overview**: `lib/analytics/overview.ts` (pure, tested) shapes the `Dashboard`; time charts go through `lib/analytics/chart.ts` (7d is read by the hour and merged to two-hour columns). The open drawer is the URL's `#hash` (`#attention`, `#brief`, `#where`, …), so the sidebar's Alerts and Brief are plain links from any page. The previous period's series come from a second `admin_analytics` read (`prevSeries`).
- **A visit** (`Visit.tsx`): five lanes (read, open, ask, email, error); a square or an event jumps the rrweb replay there (`ReplayPlayer` `ref.jump` / `onTime`).
- Harness: `/lab/dashboard` (+ `/visitors`, `/visitors/x`, `/chats`, `/chats/x`, `/music`) on fixtures; `STATUS_FIXTURE=1` for `/status`.

### Handbook (`/admin/handbook`)

The owner's private documents on how the site works, for interview revision. **The text lives only in Supabase: this repo is public, so never commit a handbook document, quote one in a commit or PR, or paste one into `docs/`.** Samples for `/lab/dashboard/handbook` are made up.

- **Asked to write or change a handbook document?** Write Markdown to a temporary file starting `# Title`, then `npm run handbook -- put <file> [--id x] [--covers "one line"] [--pos n]`. Same id = replace; it shows on the site at once, with no deploy. Also `list`, `get <id>`, `rm <id>`, `versions <id>`, `restore <version>`. Needs `.env.local` in the folder you run it from (in a worktree, link the main one). Read a neighbour with `get` first and keep its shape: `## In 30 seconds`, `## How it works`, `## Design decisions` (table), `## What went wrong` and `## Likely questions` (each entry a paragraph opening with a **bold** phrase), `## Limits`, `## Where to look`. Facts come from the code; never invent numbers or what the owner thought. Link others as `[data.md](data.md)`.
- **Tables** (`handbook_docs`, `handbook_versions`, `handbook_interviews`; service role only). A trigger files the old text on every update or delete, whoever writes.
- **Reading**: `lib/handbook.ts` (pure, tested) is the Markdown reader and derives everything from section titles: kinds, squares, `passages()` to read aloud, `questions()` for the interview. `components/admin/handbook/Blocks.tsx` renders it; an element's `data-at` must match its passage's `at`.
- **Listen** (`Player.tsx`, `/api/admin/handbook/speak`): the page names a passage by key, never sends text; clips are made once and kept in the private `handbook` bucket.
- **Mock interview** (`Interview.tsx`, `/api/admin/handbook/interview`, `lib/handbook-interview.ts`): voice mode's own session (`live.ts`, `LiveHandlers.start` points it at another endpoint) with an interviewer's brief and no tools. The page steers it with `direct(CUES.…)`; `askedNow` works out the current question from the transcript. Its orb and bars are the chat bar's own `LiveStage` inside a `.live-host`, in the accent of the look last used on the site (`ACCENT_KEY`, written by `DesignProvider`): never restyle them there. Scored by `CHAT_MODEL` against the written answers; only the score is stored. About $0.05 a minute.

### Ideas (`/admin/ideas`)

The owner's private list of ideas for the site (it replaced a local `ideas.md`; don't recreate one). Same rule as the handbook: **the list lives only in Supabase; never commit an idea, or copy the list into `docs/`, a commit or a PR.**

- **From here**: `npm run ideas -- list` (`--all` adds done ones), `get <id>`, `add "title" [--area X] [--notes "…"]`, `edit <id> [--title --area --notes --status idea|building|done]`, `rm <id>`, `restore <id>`. Add one only when the owner asks to note something down. When they ask you to build idea N, read it with `get`, set `--status building`, and `done` once it is live.
- **Tables** (`ideas`, `idea_areas` for the groups and their notes, `idea_versions`; service role only). A trigger keeps the old text on every change or delete, which is what Undo and `restore` use. `cleanIdea` (`lib/ideas.ts`, tested) is the one set of rules for the page and the script.
- **Page**: `components/admin/ideas/Ideas.tsx`. Notes are the handbook's Markdown (`Notes` in `Blocks.tsx`), including `- [ ]` checkboxes. Harness: `/lab/dashboard/ideas`, on made-up ideas.

### Costs & APIs (the Funds card, spend chart and drawers on `/admin`)

- **Exact usage per call** → `api_usage` (`supabase/api_usage_migration.sql`, service role only, 400-day prune in the `agent-prune` cron). `recordUsage()` (`lib/usage/record.ts`, fire-and-forget via `after()`) copies the provider's own `usage` numbers: `lib/openai.ts` reports every `complete`/`streamChat` call itself (tag it with `feature`), plus embeddings, captions, dictation, read-aloud (characters), voice sessions and Resend emails. Owner and local-dev calls are flagged `owner`, not skipped: they cost money too.
- **Exact $** comes from the **OpenAI Costs API** (`OPENAI_ADMIN_KEY`, read live and cached 15 min in `lib/usage/billing.ts`). The per-feature $ is exact tokens × `PRICES` in `lib/agent/pricing.ts` (cached input at the cached rate); voice (gpt-live) and read-aloud bill per audio, so their $ is only in the billed line items.
- **Run-out dates** (`lib/usage/runway.ts`, tested): OpenAI has **no balance API**, so the owner enters the balance in the dashboard (`costs.openai_balance`, written directly, never embedded) and exact spend since is subtracted. Burn = average of the last 7 full UTC days; "top up by" = run-out − 3 days.
- New OpenAI call site → pass `feature` (or call `recordUsage`). New model → add it to `PRICES`.

### RAG runtime settings

`rag.temperature` lives in `site_content` and is edited from the **Context panel** slider in edit mode — no redeploy. `app/api/chat/route.ts` reads it alongside retrieval (so the read is free) and builds the `ChatOpenAI` per request; unset/blank falls back to 0.7, and everything is clamped to 0–1.2 (above that `gpt-4o-mini` degrades).

Two traps this design exists to avoid:
- **Never write it via `upsertSiteContent`** — that embeds what it writes, which would put "Site content (rag.temperature): 0.9" into `primary_embeddings` and let the bot retrieve its own settings as a fact. `updateRagTemperature` writes directly, and `backfillPrimaryEmbeddings` skips any key under the `rag.` prefix.
- **Constants live in `lib/rag-settings.ts`, not in `app/admin/actions.ts`** — a `"use server"` module may only export async functions, and exporting a plain `const` from one is a build error that `tsc` does not catch. Only the Next compiler does, so it surfaces as a 500 at runtime.

Temperature changes phrasing variety, **not** how much the model may extrapolate — that is governed by the TIER 1/TIER 2 grounding rules. Raising it makes answers more varied, not more speculative.

### Supabase browser-client gotcha

`lib/supabase-browser.ts` MUST use `createBrowserClient` from `@supabase/ssr`, NOT `createClient` from `@supabase/supabase-js`. Only the SSR version stores sessions in cookies; the plain client uses localStorage, which server actions can't read, so `requireAuth()` would redirect every save. This was a real bug.

## Database

All in the Supabase public schema:

- `projects`, `experience`, `education` (single-row Purdue today)
- `site_content` — key/value: v7 keys `v7.{role,status,line,thesis,about,now,places,stack,faq,numbers}` (JSON as text), `profile.work_authorization` (shown only in resume fine print + the agent), `hero.name.{line1,line2}`, `contact.link.{github,linkedin,email}`, `rag.temperature`; legacy `hero.*`/`bento.*`/`contact.*` rows from the old site remain. `hero.*`/`bento.*` are never embedded (`skipEmbedding` in `lib/rag-settings.ts`: they outranked real projects in retrieval); `supabase/legacy_embeddings_cleanup.sql` clears rows embedded before that.
- `themes` — `{ slug, name, tokens(JSONB), sort_order, published }`
- `primary_embeddings` — pgvector for live content; auto-upserted on edits; respects `published` (except `site_content`). Service-role only.
- `secondary_documents` — uploaded-file metadata.
- `secondary_embeddings` — pgvector for secondary chunks; FK to `secondary_documents` `on delete cascade`.
- `contact_submissions` — rate-limit window + contact log for the inline email composer (id, created_at, ip, from_email, subject, status). Service-role only; RLS enabled with no anon policies.

- `rate_limit_hits` — generic rate-limit window (bucket, key, created_at) behind the `rate_limit_hit` RPC; pruned per call. Service-role only.
- `chat_requests` — legacy `/api/chat` counter, no longer written (superseded by `rate_limit_hits`).

RLS: content tables are `SELECT`-public (each gated on `published` where the column exists), **writes via service-role in server actions only — no table carries a write policy**; the RAG tables + `contact_submissions` + `chat_requests` + `rate_limit_hits` are service-role for read+write.

> `projects`/`experience`/`site_content` once carried `FOR ALL USING (auth.role() = 'authenticated')`, which is true for *any* signed-in user of the project — combined with open signups that let anyone rewrite the site through PostgREST with the public anon key, bypassing every app-layer guard. `supabase/tighten_content_rls.sql` removed them. **Never add a write policy keyed on `auth.role()`**; the service role bypasses RLS, so server actions need no policy at all.

### Migrations (apply via `supabase db query --linked -f supabase/<file>.sql`)

- `stage3_migration.sql` — education table + site_content seed
- `rag_pipeline_migration.sql` — pgvector + the 3 RAG tables + **HNSW** indexes + `match_primary`/`match_secondary` RPCs + RLS + Storage bucket. Apply once. (An earlier IVFFlat version under-retrieved.)
- `globe_markers_seed.sql` — UPSERT the 3 seed markers
- `resume_seed.sql` — idempotent sync of `projects` + `experience` with the canonical resume (holds the **old prose** descriptions — re-applying it overwrites the bullet form)
- `bulletize_descriptions.sql` — rewrites `projects`/`experience` descriptions into newline-separated bullet lines (rendered by `DescriptionBlock`); re-embed primary content after applying
- `contact_submissions_migration.sql` — contact composer rate-limit/log table (`contact_submissions`), service-role RLS
- `themes_*.sql` (5 files: `themes_migration`, `_add_terminal`, `_add_editor_themes`, `_add_more_themes`, `_remove_themes`) — seeded the theme set in that order, all idempotent. The live list is whatever is in the `themes` table; adding a theme is one row, not a migration.
- `seed_missing_site_content.sql` — upserts `hero.name.line2`, `contact.link.github`, `contact.link.email` (previously only component fallbacks; now DB-backed so /buffett + RAG see them)
- `tighten_content_rls.sql` — **security**: drops the `auth.role() = 'authenticated'` write policies on `projects`/`experience`/`site_content` (see the RLS note above). Idempotent.
- `chat_rate_limit_migration.sql` — `chat_requests` table for the `/api/chat` per-IP limit, plus tightens `education`'s public-read to `published = true` (drafts were readable via the anon API)
- `rate_limit_rpc_migration.sql` — `rate_limit_hits` + atomic `rate_limit_hit()` RPC (per-bucket advisory lock, per-key + global caps; execute revoked from anon/authenticated); prunes `chat_requests`
- `v7_content_migration.sql` — v7 columns (projects headline/kind/icon/ctx/v7_order, experience period, education focus/grad) + `v7.*` site_content seeds; seed-only, never overwrites edits
- `v7_faq_refresh_migration.sql` — owner's general FAQ, no graduation/start-date placeholders, `profile.work_authorization`
- `ideas_migration.sql` — the private ideas list: `ideas`, `idea_areas`, `idea_versions` (filled by a trigger), service role only
- `handbook_migration.sql` — the private handbook: `handbook_docs`, `handbook_versions` (filled by a trigger), `handbook_interviews`, and the private `handbook` bucket (service role only)
- `private_cost_settings_migration.sql` — **security**: hides `costs.*` rows of the public `site_content` table (the OpenAI balance) from anon/authenticated reads; apply before a balance is saved
- `agent_cache_purge_migration.sql` — one-time delete of every `agent_cache` row (answers cached before the personalisation fix); apply after deploying it
- `uptime_cron_migration.sql` — schedules the `rithvik-uptime` pg_cron job (unschedules first, idempotent); needs `agent_cache_metrics_migration.sql`

The linked project is **`Rithvik`** (not `rithvikpkx's Project` or `Grind-Catapult26` — three under the same org).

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

## Where to look first when something breaks

- **Wrong design on load / flash** → check the `rithvik-design` cookie and `BOOT_SCRIPT` in `lib/designs/registry.ts`; `<html data-design data-theme>` must match before first paint.
- **Design looks unstyled** → its CSS must be scoped `:root[data-design="<id>"]` and imported by `designs/<id>/index.tsx`; shared chrome primitives live in `app/(v7)/core.css`.
- **Shader blank / two canvases** → `lib/shader/runtime.ts` logs compile errors with design line numbers; a design must render exactly one `<ShaderCanvas>`.
- **Edit-mode save / `requireAuth()` redirects to login** → browser client isn't `createBrowserClient` (cookie mismatch in `lib/supabase-browser.ts`).
- **Look picker freezes or stutters while skimming** → a pick went through the sweep: the picker must call `setDesign(id, undefined, { instant: true, silent: true })`. During an external switch's sweep, check `.theme-dial-aside` (the picker's root) still has `view-transition-name: v7-dial` (app/(v7)/core.css) and no child gained its own `view-transition-name`.
- **Theme missing from the dial** → `SELECT slug,name,sort_order,published FROM themes`; palette rows are cached 60s (`getPalettes`).
- **RAG hallucinating wildly** → right chunk missing/low-ranked. Embed the question, query `match_primary` with `match_count=17`; if buried, check logs for `[rag] hyde failed`. Recovery: re-embed primary.
- **RAG canned refusal for known facts** → `[rag] empty-context guard fired` = both retrievals hit 0 rows. Verify index is HNSW: `SELECT indexdef FROM pg_indexes WHERE tablename='primary_embeddings';`.
- **RAG 500 "Embedding failed"** → `OPENAI_API_KEY` missing/exhausted (embeddings, HyDE, captioning, chat all use OpenAI).
- **RAG stale after edits** → logs for `[rag] … embed skipped:`. Recovery: SecondaryContextPanel → "Re-embed all primary content".
- **`[rag] hyde failed`** → OpenAI 429/401; retrieval falls back to raw question. **`[rag] match_secondary rpc error:`** → reapply migration (chat degrades to working source).
- **PDF upload crashes Vercel bundle** → `pdf-parse` crept back in (DOMMatrix). Use `unpdf`; `pdf-parse` MUST NOT be in `package.json`.
- **Secondary upload "MIME not supported"** → add to `TEXT_MIMES`/`IMAGE_MIMES` or add extractor in `lib/file-extractors.ts`. **"N chunks (cap 200)"** → split the file.
- **`match_primary`/`match_secondary` not found** → `rag_pipeline_migration.sql` not applied (or wrong project). Re-apply (idempotent).
- **Secondary panel missing** → edit mode only; open `/?edit` and log in first.
- **OTP email never arrives** → Resend logs first (delivered? → spam/DNS); if empty, Supabase didn't hand off → SMTP settings/key. 422 in auth logs = email not in `auth.users` or `shouldCreateUser:false` rejected it.
- **Magic link → Supabase error page** → redirect URL not allow-listed; add wildcard, re-request.
- **Magic link doesn't enter edit mode in new tab** → `?auth=ok` stripped early or callback failed; check `/auth/callback` logs.
- **OTP code rejected** → length mismatch; confirm Supabase OTP length 6–10. **"Email rate limit exceeded"** → 4/hr/email cap; wait 15 min or reuse a code.

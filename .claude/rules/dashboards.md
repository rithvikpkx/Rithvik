---
paths:
  - "app/*admin*/**"
  - "app/api/admin/**"
  - "app/*v7*/status/**"
  - "app/api/status/**"
  - "components/admin/**"
  - "lib/pixel*"
  - "lib/{analytics,usage}/**"
---

# Pixel dashboards and costs

### Pixel dashboards (`/admin`, `/status`)

Approved mockup: `docs/mockups/pixel/index.html`. Everything except the recruiter, privacy, shared-chat and Buffett pages that is not the main site wears this one dark theme (`components/admin/admin.css`, all under `.dash`, element rules in `:where()` so the embedded agent window and replay player keep theirs).

- **Every figure is squares.** `lib/pixel.ts` (pure, tested) turns data into a string of tone digits (`columns`, `checkGrid`, `waffle`, `answerGrid`, `mapGrid`, `sigilCells`, `markCells`), so server components build figures; `components/admin/Px.tsx` paints one on a canvas (flip on change, tooltip by pointer or arrow keys). List rows use `Mini` (SVG) and `Bar` (CSS) from `ui.tsx`, never a canvas per row. New figure = a function in `lib/pixel.ts` + `<Px>`.
- **Three colours, always meaning something**: lime = live or good, orange = needs attention, teal = map only ("earlier" visits). Everything else is grey. Never a fourth.
- **Map** (`PixelMap.tsx`): 144 x 54 land bitmap (`lib/pixel-art.ts`), one solid square per place, no glow; trails run to West Lafayette on a second canvas so the land never changes. "Last 24 h" comes from `visitors.last_seen` (`placesSince`). `/status` marks countries at their centre only, no trails.
- **Overview**: `lib/analytics/overview.ts` (pure, tested) shapes the `Dashboard`; time charts go through `lib/analytics/chart.ts` (7d is read by the hour and merged to two-hour columns). The open drawer is the URL's `#hash` (`#attention`, `#brief`, `#where`, …), so the sidebar's Alerts and Brief are plain links from any page. The previous period's series come from a second `admin_analytics` read (`prevSeries`).
- **A visit** (`Visit.tsx`): five lanes (read, open, ask, email, error); a square or an event jumps the rrweb replay there (`ReplayPlayer` `ref.jump` / `onTime`).
- Harness: `/lab/dashboard` (+ `/visitors`, `/visitors/x`, `/chats`, `/chats/x`, `/music`) on fixtures; `STATUS_FIXTURE=1` for `/status`.

### Costs & APIs (the Funds card, spend chart and drawers on `/admin`)

- **Exact usage per call** → `api_usage` (`supabase/api_usage_migration.sql`, service role only, 400-day prune in the `agent-prune` cron). `recordUsage()` (`lib/usage/record.ts`, fire-and-forget via `after()`) copies the provider's own `usage` numbers: `lib/openai.ts` reports every `complete`/`streamChat` call itself (tag it with `feature`), plus embeddings, captions, dictation, read-aloud (characters), voice sessions and Resend emails. Owner and local-dev calls are flagged `owner`, not skipped: they cost money too.
- **Exact $** comes from the **OpenAI Costs API** (`OPENAI_ADMIN_KEY`, read live and cached 15 min in `lib/usage/billing.ts`). The per-feature $ is exact tokens × `PRICES` in `lib/agent/pricing.ts` (cached input at the cached rate); voice (gpt-live) and read-aloud bill per audio, so their $ is only in the billed line items.
- **Run-out dates** (`lib/usage/runway.ts`, tested): OpenAI has **no balance API**, so the owner enters the balance in the dashboard (`costs.openai_balance`, written directly, never embedded) and exact spend since is subtracted. Burn = average of the last 7 full UTC days; "top up by" = run-out − 3 days.
- New OpenAI call site → pass `feature` (or call `recordUsage`). New model → add it to `PRICES`.

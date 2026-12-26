---
paths:
  - "supabase/**"
  - "lib/supabase*"
  - "app/admin/*.ts"
---

# Database and migrations

### Database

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

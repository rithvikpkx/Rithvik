-- Drop the pre-v7 hero.* / bento.* site_content embeddings: nothing renders them and they outranked real
-- projects in retrieval (bento.building 0.62 vs BoilerFrame 0.57). The backfill and upsertSiteContent now skip
-- these keys (lib/rag-settings.ts skipEmbedding), so this only clears rows written before that change.
-- Idempotent. Apply: supabase db query --linked -f supabase/legacy_embeddings_cleanup.sql
delete from public.primary_embeddings
where source_table = 'site_content'
  and (source_id like 'hero.%' or source_id like 'bento.%');

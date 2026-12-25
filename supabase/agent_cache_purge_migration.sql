-- One-time purge of the agent answer cache (bug sweep 2026-12-03, P1).
--
-- Entries written before the cacheable() fix could hold an answer personalised for a remembered visitor (their name
-- and company), or one about the case sheet / section that visitor had open, and were replayed to strangers for up to
-- 7 days. The new content hash (it now folds in the deployed commit and the look) already strands those rows, but they
-- would still sit in the table until they expire, so delete them outright.
--
-- Idempotent: deleting from an empty table is a no-op, and the guard skips projects where the cache was never created.
-- Apply AFTER the fix is deployed (otherwise the old code refills it):
--   supabase db query --linked -f supabase/agent_cache_purge_migration.sql
do $$
begin
  if to_regclass('public.agent_cache') is not null then
    delete from public.agent_cache;
  end if;
end;
$$;

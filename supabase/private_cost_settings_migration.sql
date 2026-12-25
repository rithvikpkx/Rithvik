-- site_content is publicly readable, and the dashboard saves the owner's OpenAI balance there (costs.openai_balance).
-- This hides every costs.* row from the public API; the server reads it with the service role, which skips RLS.
-- Restrictive: it narrows the existing public-read policy instead of adding to it. Idempotent.
-- Apply: supabase db query --linked -f supabase/private_cost_settings_migration.sql
drop policy if exists "costs are private" on public.site_content;
create policy "costs are private" on public.site_content
  as restrictive for select to anon, authenticated
  using (key not like 'costs.%');

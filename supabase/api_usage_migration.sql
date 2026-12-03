-- Exact per-call API usage for the admin "Costs & APIs" section (lib/usage/record.ts writes it).
-- One row per paid call: token counts copied from the provider's own `usage` field, never estimated.
-- Dollars are NOT stored here: the exact bill comes from the OpenAI Costs API at read time.
-- Additive and idempotent. Apply: supabase db query --linked -f supabase/api_usage_migration.sql

create table if not exists public.api_usage (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  provider      text not null,          -- openai | elevenlabs | resend
  feature       text not null,          -- chat | rewrite | hyde | suggestions | embed | caption | summary | transcribe | read-aloud | voice | email
  model         text,
  tokens_in     int,                    -- input tokens, including the cached ones
  tokens_out    int,
  tokens_cached int,                    -- cached input tokens (billed at the cached rate)
  chars         int,                    -- characters sent to a text-to-speech model
  ok            boolean not null default true,
  latency_ms    int,
  owner         boolean not null default false  -- the owner's own usage (still billed; shown separately)
);

create index if not exists api_usage_created_idx on public.api_usage (created_at desc);

alter table public.api_usage enable row level security;
-- Intentionally no policies: only the service role (server routes) touches this.

-- Totals per provider / feature / model / owner for a window: the dashboard's "by feature" and "providers" panels.
create or replace function public.admin_api_usage(p_since timestamptz, p_until timestamptz)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_agg(r order by r.calls desc), '[]'::jsonb) from (
    select provider, feature, coalesce(model, '') as model, owner,
      count(*)                                  as calls,
      count(*) filter (where not ok)            as errors,
      coalesce(sum(tokens_in), 0)               as tokens_in,
      coalesce(sum(tokens_out), 0)              as tokens_out,
      coalesce(sum(tokens_cached), 0)           as tokens_cached,
      coalesce(sum(chars), 0)                   as chars,
      percentile_cont(0.5) within group (order by latency_ms) as p50_ms,
      max(created_at) filter (where ok)         as last_ok,
      max(created_at) filter (where not ok)     as last_err
    from public.api_usage
    where (p_since is null or created_at >= p_since) and created_at < p_until
    group by provider, feature, coalesce(model, ''), owner
  ) r;
$$;

revoke execute on function public.admin_api_usage(timestamptz, timestamptz) from public, anon, authenticated;

-- Same 400-day retention as agent_requests; called by the daily agent-prune cron.
create or replace function public.api_usage_prune()
returns void
language sql
set search_path = public
as $$
  delete from public.api_usage where created_at < now() - interval '400 days';
$$;

revoke execute on function public.api_usage_prune() from public, anon, authenticated;

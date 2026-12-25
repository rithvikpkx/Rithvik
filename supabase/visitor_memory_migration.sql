-- Conversation memory ("It remembers you"): a short, name-free recap of what a returning browser asked the agent
-- about, so RAG can pick up where they left off. Keyed on the first-party `rv_id` visitor id; the owner's browser,
-- evals and bots never get a row (the app never writes one for them).
-- Additive and idempotent, safe with older code still running: one new table, two nullable/defaulted columns, one
-- function. No drops, no renames. Service-role only (RLS on, NO policies), like tracking_migration.sql.
-- One backfill (recap_at, below) so no conversation from before the notice is ever summarized; apply it right before
-- the merge to main, since conversations production logs between the apply and the deploy have no notice either.
-- Written by lib/track/recap.ts; read by lib/track/store.ts knownVisitor(); erased by forgetVisitor() and the
-- owner's Forget button; disclosed on /privacy. Retention: 90 days from the last update (memory_prune(), daily).

create table if not exists public.visitor_memory (
  visitor_id  uuid primary key references public.visitors(id) on delete cascade, -- deleting a visitor erases it
  summary     text not null default '' check (char_length(summary) <= 400),       -- "Asked about …", never verbatim
  topics      text[] not null default '{}' check (cardinality(topics) <= 12),     -- canonical names only (projects, roles, site parts)
  open_loops  text[] not null default '{}' check (cardinality(open_loops) <= 4),  -- what they wanted next about his work
  hiring      boolean not null default false,                                     -- they said they are hiring (job post stays on visitors)
  sessions    int not null default 0,                                             -- conversations folded into this memory
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '90 days'             -- pushed to now() + 90 days on every upsert
);
create index if not exists visitor_memory_expires_idx on public.visitor_memory (expires_at);

-- When a conversation was folded into memory (or judged to have nothing to remember). Null = not yet.
-- Conversations that happened before the memory notice existed are never summarized: the first time the column is
-- added, every existing session is marked done. Guarded by the column's existence, so a re-run backfills nothing.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'agent_sessions' and column_name = 'recap_at') then
    alter table public.agent_sessions add column recap_at timestamptz;
    update public.agent_sessions set recap_at = now();
  end if;
end $$;
create index if not exists agent_sessions_recap_pending_idx on public.agent_sessions (last_at)
  where recap_at is null and visitor_id is not null;

-- "Forget me" sets this, so later conversations from the browser are never recapped.
alter table public.visitors add column if not exists memory_off boolean not null default false;

alter table public.visitor_memory enable row level security;
-- Intentionally no policies: anon and authenticated users get nothing. The table grants are revoked as well,
-- so even a policy added by mistake later would not expose it.
revoke all on table public.visitor_memory from anon, authenticated;

-- Retention: a memory lives 90 days from its last update (conversation logs keep 180; see agent_prune()).
-- Scheduled by Vercel Cron (/api/cron/visitor-recap, vercel.json), after that day's recaps.
create or replace function public.memory_prune() returns void
language sql
set search_path = public
as $$
  delete from public.visitor_memory where expires_at < now();
$$;
revoke execute on function public.memory_prune() from public, anon, authenticated;
grant execute on function public.memory_prune() to service_role;

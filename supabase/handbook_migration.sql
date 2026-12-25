-- The owner's private handbook (/admin/handbook): documents, their earlier versions, mock interview scores, and a
-- private bucket for the read-aloud clips. The text itself is never in this repo (it is public): it lives only here.
-- Service role only: RLS on, no policies, table grants revoked. Additive and idempotent.
-- Apply: supabase db query --linked -f supabase/handbook_migration.sql

create table if not exists public.handbook_docs (
  id          text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(id) <= 60), -- its address
  title       text not null check (char_length(title) between 1 and 160),
  covers      text not null default '' check (char_length(covers) <= 400), -- one line for the list
  body        text not null check (char_length(body) <= 200000),           -- Markdown, without the title
  pos         int  not null default 0,                                     -- reading order
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- What a document said before each change, or before it was deleted. No foreign key, so a deleted one can come back.
create table if not exists public.handbook_versions (
  id           bigint generated always as identity primary key,
  doc_id       text not null,
  title        text not null,
  covers       text not null,
  body         text not null,
  replaced_at  timestamptz not null default now()
);
create index if not exists handbook_versions_doc_idx on public.handbook_versions (doc_id, id desc);

create table if not exists public.handbook_interviews (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  scope        text not null,
  interviewer  text not null,
  seconds      int  not null default 0,
  made         int  not null default 0, -- points covered
  total        int  not null default 0,
  score        jsonb not null           -- per question: covered, missed (lib/handbook-interview.ts Score)
);
create index if not exists handbook_interviews_recent_idx on public.handbook_interviews (created_at desc);

-- A trigger keeps the history, so it holds however a document is written (the site, the script, by hand). 50 per document.
create or replace function public.handbook_keep_version() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' or (old.title, old.covers, old.body) is distinct from (new.title, new.covers, new.body) then
    insert into public.handbook_versions (doc_id, title, covers, body) values (old.id, old.title, old.covers, old.body);
    delete from public.handbook_versions where doc_id = old.id and id not in
      (select id from public.handbook_versions where doc_id = old.id order by id desc limit 50);
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists handbook_keep_version on public.handbook_docs;
create trigger handbook_keep_version before update or delete on public.handbook_docs
  for each row execute function public.handbook_keep_version();
revoke execute on function public.handbook_keep_version() from public, anon, authenticated;

alter table public.handbook_docs       enable row level security;
alter table public.handbook_versions   enable row level security;
alter table public.handbook_interviews enable row level security;
-- Intentionally no policies, and no grants either: a policy added by mistake later would still expose nothing.
revoke all on table public.handbook_docs, public.handbook_versions, public.handbook_interviews from anon, authenticated;

-- Private bucket for read-aloud clips: <document>/<voice>-<text key>.mp3
insert into storage.buckets (id, name, public) values ('handbook', 'handbook', false) on conflict (id) do nothing;

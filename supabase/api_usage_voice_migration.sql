-- ElevenLabs voice mode on api_usage: one row per conversation from the post-call webhook, with its length and the
-- credits ElevenLabs charged (metadata.cost). Additive and idempotent.
-- Apply: supabase db query --linked -f supabase/api_usage_voice_migration.sql
alter table public.api_usage add column if not exists audio_ms int;  -- conversation length (voice mode)
alter table public.api_usage add column if not exists credits  int;  -- ElevenLabs credits charged
alter table public.api_usage add column if not exists ref      text; -- the provider's id for the call (ElevenLabs conversation id), for dedupe
create unique index if not exists api_usage_ref_key on public.api_usage (provider, ref) where ref is not null;

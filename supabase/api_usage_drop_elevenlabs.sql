-- Removes what the ElevenLabs voice trial added to api_usage: its usage rows, the dedupe index and the three columns
-- only its webhook wrote. Idempotent. Apply after deploying the code without ElevenLabs:
--   supabase db query --linked -f supabase/api_usage_drop_elevenlabs.sql
delete from public.api_usage where provider = 'elevenlabs';
drop index if exists public.api_usage_ref_key;
alter table public.api_usage drop column if exists audio_ms, drop column if exists credits, drop column if exists ref;

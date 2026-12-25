-- Schedules the /status uptime pinger (bug sweep 2026-12-03, P2: /status said "Waiting for the first health check"
-- forever because this launch step was never run). uptime_tick() and its tables come from
-- supabase/agent_cache_metrics_migration.sql, which must be applied first; pg_cron and pg_net must be enabled.
--
-- Every 5 minutes it records the previous ping's answer and sends the next GET to https://rithvik.ai/api/health.
-- Run only once the v7 site (which has /api/health) serves the apex, or every ping records a failure.
--
-- Idempotent: an existing job of the same name is unscheduled first, so re-running replaces it rather than adding a
-- second one.
--   supabase db query --linked -f supabase/uptime_cron_migration.sql
-- To stop it:   select cron.unschedule('rithvik-uptime');
-- To inspect:   select * from cron.job_run_details order by start_time desc limit 5;
--               select * from public.uptime_checks order by at desc limit 5;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'rithvik-uptime') then
    perform cron.unschedule('rithvik-uptime');
  end if;
end;
$$;

select cron.schedule('rithvik-uptime', '*/5 * * * *', $$select public.uptime_tick('https://rithvik.ai/api/health')$$);

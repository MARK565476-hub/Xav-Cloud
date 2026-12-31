-- Keep Render free worker servers awake (they sleep after 15 minutes without traffic).
-- Uses Supabase pg_cron + pg_net. Run once on the Supabase project; the URLs are public health checks.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.unschedule('keep-render-workers-awake')
where exists (select 1 from cron.job where jobname = 'keep-render-workers-awake');

select cron.schedule(
  'keep-render-workers-awake',
  '*/5 * * * *',
  $job$
    select net.http_get('https://xav-cloud.onrender.com/healthz', timeout_milliseconds := 30000);
    select net.http_get('https://xav-worker-02.onrender.com/healthz', timeout_milliseconds := 30000);
    select net.http_get('https://xav-worker-03.onrender.com/healthz', timeout_milliseconds := 30000);
  $job$
);

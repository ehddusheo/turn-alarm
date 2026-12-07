-- Provision firstcut_push_dispatch in Supabase Vault with the value of the
-- FIRSTCUT_PUSH_DISPATCH Edge Function secret before enabling the job.
select cron.schedule(
  'firstcut-push-dispatch', '15 seconds',
  $$select public.firstcut_dispatch_due_push()$$
);

select cron.schedule(
  'firstcut-push-cleanup', '17 19 * * *',
  $$
  delete from public.firstcut_push_jobs
   where due < (extract(epoch from now() - interval '2 days') * 1000)::bigint;
  delete from public.firstcut_push_devices
   where updated_at < now() - interval '400 days';
  delete from cron.job_run_details
   where start_time < now() - interval '2 days'
     and jobid in (select jobid from cron.job where jobname in ('firstcut-push-dispatch', 'firstcut-push-cleanup'));
  $$
);

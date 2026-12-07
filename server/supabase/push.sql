create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.firstcut_push_devices (
  device_hash text primary key,
  endpoint text not null unique,
  subscription jsonb not null,
  updated_at timestamptz not null default now(),
  tested_at timestamptz
);

create table if not exists public.firstcut_push_jobs (
  device_hash text not null references public.firstcut_push_devices on delete cascade,
  mission text not null,
  due bigint not null,
  next_attempt timestamptz not null,
  attempts integer not null default 0,
  finished boolean not null default false,
  primary key (device_hash, mission, due)
);

create index if not exists firstcut_push_due
  on public.firstcut_push_jobs (next_attempt) where not finished;

alter table public.firstcut_push_devices enable row level security;
alter table public.firstcut_push_jobs enable row level security;
revoke all on public.firstcut_push_devices, public.firstcut_push_jobs from public, anon, authenticated;

create or replace function public.firstcut_push_command(command text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  device text := data->>'device';
  target text := data->>'endpoint';
  current_time_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  result jsonb;
begin
  if command = 'sync' then
    insert into public.firstcut_push_devices(device_hash, endpoint, subscription)
    values (device, data->'subscription'->>'endpoint', data->'subscription')
    on conflict (device_hash) do update set
      endpoint = excluded.endpoint, subscription = excluded.subscription, updated_at = now();

    delete from public.firstcut_push_jobs j
    where j.device_hash = device and not j.finished and not exists (
      select from jsonb_to_recordset(data->'jobs') as e(mission text, due bigint)
      where e.mission = j.mission and e.due = j.due
    );
    insert into public.firstcut_push_jobs(device_hash, mission, due, next_attempt)
      select device, e.mission, e.due, to_timestamp(e.due / 1000.0)
      from jsonb_to_recordset(data->'jobs') as e(mission text, due bigint)
      where e.due >= current_time_ms - 5000 and e.due <= current_time_ms + 31536000000
      on conflict do nothing;
    return '{"active":true}'::jsonb;
  end if;

  if command = 'disable' then
    delete from public.firstcut_push_devices where device_hash = device;
    return '{"disabled":true}'::jsonb;
  end if;

  if command = 'test' then
    update public.firstcut_push_devices
       set tested_at = now()
     where device_hash = device and (tested_at is null or tested_at <= now() - interval '30 seconds')
     returning subscription into result;
    if result is not null then return jsonb_build_object('subscription', result); end if;
    if exists (select from public.firstcut_push_devices where device_hash = device) then
      return '{"error":"too_soon"}'::jsonb;
    end if;
    return '{"error":"inactive"}'::jsonb;
  end if;

  if command = 'claim' then
    with available as (
      select j.device_hash, j.mission, j.due
      from public.firstcut_push_jobs j
      where not j.finished and j.attempts < 3 and j.next_attempt <= now() and j.due >= current_time_ms - 180000
      order by j.next_attempt
      limit 16
      for update of j skip locked
    ), claimed as (
      update public.firstcut_push_jobs j
         set attempts = j.attempts + 1, next_attempt = now() + interval '40 seconds'
        from available a
       where (j.device_hash, j.mission, j.due) = (a.device_hash, a.mission, a.due)
       returning j.device_hash, j.mission, j.due
    )
    select coalesce(jsonb_agg(jsonb_build_object('device', j.device_hash, 'mission', j.mission,
           'due', j.due, 'subscription', d.subscription)), '[]'::jsonb)
    into result from claimed j join public.firstcut_push_devices d using (device_hash);
    return result;
  end if;

  if command = 'finish' then
    update public.firstcut_push_jobs set finished = true
     where device_hash = device and mission = data->>'mission' and due = (data->>'due')::bigint;
    return '{"saved":true}'::jsonb;
  end if;

  if command = 'expired' then
    delete from public.firstcut_push_devices where device_hash = device and endpoint = target;
    return '{"disabled":true}'::jsonb;
  end if;

  return '{"error":"unknown"}'::jsonb;
exception when unique_violation then
  return '{"error":"subscription_in_use"}'::jsonb;
end;
$$;

revoke execute on function public.firstcut_push_command(text, jsonb) from public, anon, authenticated;
grant execute on function public.firstcut_push_command(text, jsonb) to service_role;

create or replace function public.firstcut_dispatch_due_push()
returns void language plpgsql security definer set search_path = '' as $$
declare
  dispatch_secret text;
begin
  if not exists (
    select from public.firstcut_push_jobs
    where not finished and attempts < 3 and next_attempt <= now()
      and due >= (extract(epoch from now()) * 1000)::bigint - 180000
  ) then return; end if;

  select decrypted_secret into dispatch_secret from vault.decrypted_secrets
  where name = 'firstcut_push_dispatch';
  if dispatch_secret is null then return; end if;
  perform net.http_post(
    url := 'https://oliqosufwcubqaqugodf.supabase.co/functions/v1/firstcut-push/dispatch',
    headers := jsonb_build_object('Authorization', 'Bearer ' || dispatch_secret),
    timeout_milliseconds := 12000
  );
end;
$$;

revoke execute on function public.firstcut_dispatch_due_push() from public, anon, authenticated;

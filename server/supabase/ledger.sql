create table if not exists public.hankan_photo_months (
  month text primary key,
  requests bigint not null default 0,
  members jsonb not null default '{}',
  models jsonb not null default '{}'
);

alter table public.hankan_photo_months enable row level security;
revoke all on public.hankan_photo_months from public, anon, authenticated;

create or replace function public.hankan_photo_ledger(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  day_key text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  month_key text := left(day_key, 7);
  ledger public.hankan_photo_months%rowtype;
  member_name text := payload->>'member';
  member_row jsonb;
  per_month bigint;
  per_day bigint;
  remaining bigint;
  usage jsonb := payload->'usage';
  model_name text := usage->>'model';
  model_row jsonb;
begin
  insert into public.hankan_photo_months(month) values (month_key)
  on conflict (month) do nothing;
  select * into ledger from public.hankan_photo_months where month = month_key for update;

  if action = '/summary' then
    return jsonb_build_object('status', 200, 'body', jsonb_build_object(
      'month', month_key, 'requests', ledger.requests, 'models', ledger.models));
  end if;

  if action = '/record' then
    if model_name is null or model_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$' then
      return jsonb_build_object('status', 400, 'body', '{}'::jsonb);
    end if;
    model_row := coalesce(ledger.models->model_name, '{}'::jsonb);
    model_row := model_row || jsonb_build_object(
      'requests', coalesce((model_row->>'requests')::bigint, 0) + 1,
      'input', coalesce((model_row->>'input')::bigint, 0) + coalesce((usage->>'input')::bigint, 0),
      'output', coalesce((model_row->>'output')::bigint, 0) + coalesce((usage->>'output')::bigint, 0),
      'usdNanos', coalesce((model_row->>'usdNanos')::bigint, 0) + coalesce((usage->>'usdNanos')::bigint, 0)
    );
    if usage->>'usdNanos' is null then
      model_row := model_row || jsonb_build_object('unpriced', coalesce((model_row->>'unpriced')::bigint, 0) + 1);
    end if;
    update public.hankan_photo_months set models = ledger.models || jsonb_build_object(model_name, model_row)
    where month = month_key;
    return jsonb_build_object('status', 200, 'body', '{"saved": true}'::jsonb);
  end if;

  if action not in ('/status', '/reserve') or member_name is null then
    return jsonb_build_object('status', 404, 'body', '{}'::jsonb);
  end if;
  member_row := coalesce(ledger.members->member_name, '{}'::jsonb);
  per_month := coalesce((member_row->>'total')::bigint, 0);
  per_day := coalesce((member_row->>day_key)::bigint, 0);
  remaining := greatest(0, least(
    (payload->>'monthly')::bigint - per_month,
    (payload->>'daily')::bigint - per_day,
    (payload->>'global')::bigint - ledger.requests
  ));
  if action = '/status' then
    return jsonb_build_object('status', 200, 'body', jsonb_build_object('active', true, 'remaining', remaining));
  end if;
  if remaining = 0 then
    return jsonb_build_object('status', 429, 'body', '{"error":"beta_limit"}'::jsonb);
  end if;
  update public.hankan_photo_months set requests = ledger.requests + 1,
    members = ledger.members || jsonb_build_object(
      member_name, member_row || jsonb_build_object('total', per_month + 1, day_key, per_day + 1)
    )
  where month = month_key;
  return jsonb_build_object('status', 200, 'body', jsonb_build_object('remaining', remaining - 1));
end;
$$;

revoke execute on function public.hankan_photo_ledger(text, jsonb) from public, anon, authenticated;
grant execute on function public.hankan_photo_ledger(text, jsonb) to service_role;

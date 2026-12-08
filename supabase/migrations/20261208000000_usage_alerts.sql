-- Electricity usage per room and month, and alerts when a room uses far more than usual.
-- The anomaly score itself is worked out by the app (lib/anomaly.ts); the server stores alerts
-- with the service role, and staff can only record their verdict on each one.

-- Units used per room per month, and the days people stayed in it, so use can be compared per
-- person. security_invoker: callers see only what their own row level security allows.
create view public.room_usage with (security_invoker = true) as
select r.room_id,
       r.month,
       r.curr_reading - r.prev_reading as units,
       coalesce((select sum(public.stay_days(r.month, t.move_in, t.move_out))
                   from public.tenants t where t.room_id = r.room_id), 0)::int as occupant_days,
       r.occupants
  from public.meter_readings r;

create table public.usage_alerts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  units numeric(12, 2) not null,
  expected_units numeric(12, 2) not null,
  score numeric(6, 1) not null,
  status text not null default 'open' check (status in ('open', 'real', 'expected')),
  feedback_by uuid references public.profiles (id) on delete set null,
  feedback_at timestamptz,
  created_at timestamptz not null default now(),
  unique (room_id, month)
);
alter table public.usage_alerts enable row level security;

create policy "staff read usage alerts" on public.usage_alerts
  for select to authenticated
  using ((select public.is_staff()) and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = (select public.app_pg())));
create policy "staff review usage alerts" on public.usage_alerts
  for update to authenticated
  using ((select public.is_staff()) and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = (select public.app_pg())))
  with check ((select public.is_staff()) and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = (select public.app_pg())));

revoke insert, update, delete on public.usage_alerts from anon, authenticated;
grant update (status) on public.usage_alerts to authenticated;

-- whoever changes the verdict is recorded as the reviewer
create function public.stamp_usage_alert_review() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.feedback_by := auth.uid();
    new.feedback_at := now();
  end if;
  return new;
end;
$$;
create trigger usage_alerts_review before update on public.usage_alerts
  for each row execute function public.stamp_usage_alert_review();

create index on public.usage_alerts (status, month desc);

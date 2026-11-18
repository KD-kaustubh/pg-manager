-- Charge rent and electricity by the days a tenant actually stayed in the month.

alter table public.tenants
  add column notice_given_on date,
  add column last_day date;

-- Days a tenant stayed in a billing month (p_month = first day of the month).
-- p_end is their last day, or null if they are still staying.
create function public.stay_days(p_month date, p_move_in date, p_end date) returns int
language sql immutable as $$
  select greatest(
    0,
    least((p_month + interval '1 month' - interval '1 day')::date, coalesce(p_end, 'infinity'::date))
      - greatest(p_month, p_move_in) + 1
  )::int
$$;

create function public.days_in_month(p_month date) returns int
language sql immutable as $$
  select extract(day from (p_month + interval '1 month' - interval '1 day'))::int
$$;

-- Today in India, whatever timezone the database runs in.
create function public.today() returns date
language sql stable as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Put electricity on unpaid bills. A bill carries every charge up to its month
-- that an earlier bill has not already carried, so a reading entered after a
-- tenant has paid that month's rent rolls on to their next bill instead of being lost.
create or replace function public.refresh_invoice_electricity(p_pg uuid, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare
  i record;
begin
  for i in
    select id, tenant_id, month from public.invoices
     where pg_id = p_pg and status = 'due'
     order by tenant_id, month
  loop
    update public.invoices
       set electricity_amount = greatest(0,
             coalesce((select sum(ec.amount)
                         from public.electricity_charges ec
                         join public.meter_readings mr on mr.id = ec.reading_id
                        where ec.tenant_id = i.tenant_id and mr.month <= i.month), 0)
           - coalesce((select sum(o.electricity_amount)
                         from public.invoices o
                        where o.tenant_id = i.tenant_id and o.month < i.month), 0))
     where id = i.id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------- electricity
-- Split one room's bill between everyone who stayed in the room that month,
-- in proportion to the days each stayed. Works in paise with a largest-remainder
-- split, so the shares always add up to the exact bill (same rule as lib/billing.ts).
create or replace function public.split_electricity(p_reading_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  r public.meter_readings;
  v_pg uuid;
  v_units numeric;
  v_total bigint;
  v_weight bigint;
  v_n int;
begin
  select * into r from public.meter_readings where id = p_reading_id;
  if not found then raise exception 'reading not found'; end if;

  select pg_id into v_pg from public.rooms where id = r.room_id;
  if not public.is_staff() or v_pg is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;

  v_units := r.curr_reading - r.prev_reading;
  v_total := round(v_units * r.rate_per_unit * 100);

  select count(*), coalesce(sum(d.days), 0) into v_n, v_weight
    from public.tenants t
    cross join lateral (select public.stay_days(r.month, t.move_in, coalesce(t.move_out, t.last_day)) as days) d
   where t.room_id = r.room_id and d.days > 0;

  delete from public.electricity_charges where reading_id = r.id;

  if v_n > 0 then
    insert into public.electricity_charges (reading_id, tenant_id, units_share, amount)
    select r.id,
           s.tenant_id,
           round(v_units * s.days / v_weight, 2),
           (s.base + case when s.rn <= v_total - sum(s.base) over () then 1 else 0 end) / 100.0
      from (
        select t.id as tenant_id,
               d.days,
               (v_total * d.days) / v_weight as base,
               row_number() over (order by (v_total * d.days) % v_weight desc, t.full_name, t.id) as rn
          from public.tenants t
          cross join lateral (select public.stay_days(r.month, t.move_in, coalesce(t.move_out, t.last_day))::bigint as days) d
         where t.room_id = r.room_id and d.days > 0
      ) s;
  end if;

  update public.meter_readings
     set occupants = v_n, total_amount = v_total / 100.0
   where id = r.id;

  perform public.refresh_invoice_electricity(v_pg, r.month);
  return v_n;
end;
$$;

-- ---------------------------------------------------------------- rent bills
drop function public.generate_monthly_invoices(date, int);

-- One bill per tenant who stayed at least one day of the month. Rent is
-- monthly rent x days stayed / days in the month. Safe to run again.
create function public.generate_monthly_invoices(p_month date) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_pg uuid := public.app_pg();
  v_month date := date_trunc('month', p_month)::date;
  v_dim int := public.days_in_month(date_trunc('month', p_month)::date);
  v_due int;
  v_count int;
begin
  if not public.is_staff() then raise exception 'not allowed'; end if;
  select due_day into v_due from public.pgs where id = v_pg;

  insert into public.invoices (pg_id, tenant_id, month, rent_amount, due_date)
  select t.pg_id,
         t.id,
         v_month,
         round(t.monthly_rent * d.days / v_dim, 2),
         greatest(v_month + (v_due - 1), t.move_in)
    from public.tenants t
    cross join lateral (select public.stay_days(v_month, t.move_in, coalesce(t.move_out, t.last_day)) as days) d
   where t.pg_id = v_pg and d.days > 0
  on conflict (tenant_id, month) do nothing;
  get diagnostics v_count = row_count;

  perform public.refresh_invoice_electricity(v_pg, v_month);
  return v_count;
end;
$$;

revoke execute on function public.generate_monthly_invoices(date) from public, anon;
grant execute on function public.generate_monthly_invoices(date) to authenticated;

-- After a tenant's last day changes: fix the rent on their unpaid bills and
-- drop unpaid bills for months they will not be here at all.
create function public.recalc_invoice_rent(p_tenant uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.invoices i
   using public.tenants t
   where t.id = p_tenant and i.tenant_id = t.id and i.status = 'due'
     and public.stay_days(i.month, t.move_in, coalesce(t.move_out, t.last_day)) = 0;

  update public.invoices i
     set rent_amount = round(
           t.monthly_rent * public.stay_days(i.month, t.move_in, coalesce(t.move_out, t.last_day))
             / public.days_in_month(i.month), 2)
    from public.tenants t
   where t.id = p_tenant and i.tenant_id = t.id and i.status = 'due';
end;
$$;
revoke execute on function public.recalc_invoice_rent(uuid) from public, anon, authenticated;

-- Move-out notice, check-out and deposit settlement.

create type public.settlement_status as enum ('pending', 'finalised', 'refunded');

create table public.deposit_settlements (
  id uuid primary key default gen_random_uuid(),
  pg_id uuid not null references public.pgs (id) on delete cascade,
  tenant_id uuid not null unique references public.tenants (id) on delete cascade,
  deposit numeric(10, 2) not null,            -- deposit actually received (0 if it never was)
  maintenance_fee numeric(10, 2) not null,    -- never refunded
  monthly_rent numeric(10, 2) not null,
  notice_days_required int not null,
  notice_days_given int not null,
  short_notice_days int not null default 0,
  short_notice_amount numeric(10, 2) not null default 0,
  short_notice_waived boolean not null default false,
  unpaid_dues numeric(10, 2) not null default 0,
  unbilled_electricity numeric(10, 2) not null default 0,
  rent_credit numeric(10, 2) not null default 0,
  other_deductions jsonb not null default '[]',   -- [{ "label": "...", "amount": 250 }]
  refund_amount numeric(10, 2),                    -- null until finalised; negative = tenant owes
  status public.settlement_status not null default 'pending',
  finalised_at timestamptz,
  refunded_at timestamptz,
  refund_ref text,
  created_at timestamptz not null default now()
);
create index on public.deposit_settlements (pg_id, status);
alter table public.deposit_settlements enable row level security;

create policy "tenant reads own, staff reads pg" on public.deposit_settlements
  for select to authenticated
  using (tenant_id = public.app_tenant_id() or (public.is_staff() and pg_id = public.app_pg()));
create policy "staff update settlements" on public.deposit_settlements
  for update to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());

-- payments can now also be "taken from the deposit" (no Razorpay order)
alter table public.payments
  add column method text not null default 'razorpay' check (method in ('razorpay', 'deposit', 'cash')),
  alter column razorpay_order_id drop not null;

-- ---------------------------------------------------------------- helpers
-- A tenant who has left can still sign in to see their bills and refund.
create or replace function public.app_tenant_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.tenants
   where profile_id = auth.uid()
   order by (status = 'active') desc, created_at desc
   limit 1
$$;

create or replace function public.app_room_id() returns uuid
language sql stable security definer set search_path = public as $$
  select room_id from public.tenants where id = public.app_tenant_id()
$$;

-- Tenants see their room's readings only for the months they stayed there.
create function public.app_can_see_reading(p_room uuid, p_month date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tenants t
     where t.id = public.app_tenant_id()
       and t.room_id = p_room
       and public.stay_days(p_month, t.move_in, t.move_out) > 0
  )
$$;

drop policy "tenant reads own room, staff reads pg" on public.meter_readings;
create policy "tenant reads own room, staff reads pg" on public.meter_readings
  for select to authenticated
  using (
    public.app_can_see_reading(room_id, month)
    or (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()))
  );

-- only people still staying can raise complaints
drop policy "tenant raises complaint" on public.complaints;
create policy "tenant raises complaint" on public.complaints
  for insert to authenticated
  with check (
    tenant_id = public.app_tenant_id()
    and pg_id = public.app_pg()
    and status = 'open'
    and exists (select 1 from public.tenants t where t.id = tenant_id and t.status = 'active')
  );

-- ---------------------------------------------------------------- notice
-- The notice date is kept when the last day is changed later, so the notice
-- period is always "days between first telling us and actually leaving".
create function public.give_notice(p_last_day date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid;
begin
  select id into v_tenant from public.tenants where profile_id = auth.uid() and status = 'active';
  if v_tenant is null then raise exception 'not allowed'; end if;
  if p_last_day < public.today() then raise exception 'Your last day cannot be in the past'; end if;
  if p_last_day > public.today() + 180 then raise exception 'Your last day is too far away'; end if;

  update public.tenants
     set last_day = p_last_day, notice_given_on = coalesce(notice_given_on, public.today())
   where id = v_tenant;
  perform public.recalc_invoice_rent(v_tenant);
end;
$$;

create function public.cancel_notice() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid;
begin
  select id into v_tenant from public.tenants where profile_id = auth.uid() and status = 'active';
  if v_tenant is null then raise exception 'not allowed'; end if;
  update public.tenants set last_day = null, notice_given_on = null where id = v_tenant;
  perform public.recalc_invoice_rent(v_tenant);
end;
$$;

-- Staff record (or clear, with a null last day) a notice a tenant gave in person.
create function public.give_notice_for(p_tenant uuid, p_last_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff()
     or not exists (select 1 from public.tenants where id = p_tenant and pg_id = public.app_pg() and status = 'active') then
    raise exception 'not allowed';
  end if;
  if p_last_day is null then
    update public.tenants set last_day = null, notice_given_on = null where id = p_tenant;
  else
    if p_last_day < public.today() then raise exception 'The last day cannot be in the past'; end if;
    update public.tenants
       set last_day = p_last_day, notice_given_on = coalesce(notice_given_on, public.today())
     where id = p_tenant;
  end if;
  perform public.recalc_invoice_rent(p_tenant);
end;
$$;

-- ---------------------------------------------------------------- check-out
-- Tenant leaves: bed is freed, bills are corrected to the days stayed, and a
-- pending settlement is opened. The money is worked out when it is finalised.
create function public.check_out(p_tenant uuid, p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t public.tenants;
  v_required int;
  v_given int;
  v_id uuid;
begin
  select * into t from public.tenants where id = p_tenant and status = 'active' for update;
  if not found or not public.is_staff() or t.pg_id is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;
  if p_date > public.today() then raise exception 'The check-out date cannot be in the future'; end if;
  if p_date < t.move_in then raise exception 'The check-out date is before the move-in date'; end if;

  select notice_days into v_required from public.pgs where id = t.pg_id;
  v_given := greatest(0, p_date - coalesce(t.notice_given_on, p_date));

  update public.tenants
     set status = 'left', move_out = p_date, last_day = p_date,
         notice_given_on = coalesce(notice_given_on, p_date)
   where id = p_tenant;
  update public.beds set tenant_id = null where tenant_id = p_tenant;
  perform public.recalc_invoice_rent(p_tenant);

  insert into public.deposit_settlements (
    pg_id, tenant_id, deposit, maintenance_fee, monthly_rent,
    notice_days_required, notice_days_given, short_notice_days
  ) values (
    t.pg_id, p_tenant,
    case when t.deposit_status = 'held' then t.deposit_amount else 0 end,
    t.maintenance_fee, t.monthly_rent,
    v_required, v_given, greatest(0, v_required - v_given)
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Lock in the settlement. The amounts are worked out by the app (lib/settlement.ts);
-- this stores them and pays the tenant's unpaid bills from the deposit in one step.
create function public.finalise_settlement(
  p_tenant uuid,
  p_short_notice_amount numeric,
  p_waived boolean,
  p_unpaid_dues numeric,
  p_unbilled_electricity numeric,
  p_rent_credit numeric,
  p_other jsonb,
  p_refund numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare
  s public.deposit_settlements;
  v_due numeric;
begin
  select * into s from public.deposit_settlements where tenant_id = p_tenant for update;
  if not found or not public.is_staff() or s.pg_id is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;
  if s.status <> 'pending' then raise exception 'This settlement is already finalised'; end if;

  select coalesce(sum(total), 0) into v_due from public.invoices where tenant_id = p_tenant and status = 'due';
  if v_due <> p_unpaid_dues then
    raise exception 'The bills changed while this page was open. Reload and check again.';
  end if;

  insert into public.payments (invoice_id, amount, status, method, paid_at)
  select id, total, 'captured', 'deposit', now() from public.invoices where tenant_id = p_tenant and status = 'due';
  update public.invoices set status = 'paid', paid_at = now() where tenant_id = p_tenant and status = 'due';

  update public.deposit_settlements
     set short_notice_amount = p_short_notice_amount,
         short_notice_waived = p_waived,
         unpaid_dues = p_unpaid_dues,
         unbilled_electricity = p_unbilled_electricity,
         rent_credit = p_rent_credit,
         other_deductions = coalesce(p_other, '[]'::jsonb),
         refund_amount = p_refund,
         status = 'finalised',
         finalised_at = now()
   where id = s.id;
end;
$$;

revoke execute on function public.give_notice(date) from public, anon;
revoke execute on function public.cancel_notice() from public, anon;
revoke execute on function public.give_notice_for(uuid, date) from public, anon;
revoke execute on function public.check_out(uuid, date) from public, anon;
revoke execute on function public.finalise_settlement(uuid, numeric, boolean, numeric, numeric, numeric, jsonb, numeric) from public, anon;
grant execute on function public.give_notice(date) to authenticated;
grant execute on function public.cancel_notice() to authenticated;
grant execute on function public.give_notice_for(uuid, date) to authenticated;
grant execute on function public.check_out(uuid, date) to authenticated;
grant execute on function public.finalise_settlement(uuid, numeric, boolean, numeric, numeric, numeric, jsonb, numeric) to authenticated;

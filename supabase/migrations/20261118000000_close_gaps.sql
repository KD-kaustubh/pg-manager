-- Gaps left after the 2026-11-16 audit fixes.
-- 1. A paid token holds a bed in one locked step, so two payments can't take the same bed.
-- 2. People who have left no longer read the menu, notices or beds; tenants see only their own bed.
-- 3. The deposit settlement is recalculated in the database before it is stored.
-- 4. Row level security calls its helper functions once per query, not once per row.

-- ================================================================ 1. bed holds

-- Marks a booking's token as paid and holds a bed for it: the bed chosen at checkout if it is
-- still empty and not held by someone else, otherwise the next free bed of that type, or none.
-- Beds are locked while choosing, so two payments arriving together never get the same bed.
create function public.hold_bed(p_booking uuid, p_amount numeric, p_held_until date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  v_bed uuid;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found'; end if;

  if b.bed_id is not null then
    select bd.id into v_bed
      from public.beds bd join public.rooms r on r.id = bd.room_id
     where bd.id = b.bed_id and r.pg_id = b.pg_id and bd.tenant_id is null
       for update of bd;
    if v_bed is not null and exists (
      select 1 from public.bookings o
       where o.bed_id = v_bed and o.id <> b.id and o.status = 'token_paid' and o.held_until >= public.today()
    ) then
      v_bed := null;
    end if;
  end if;

  if v_bed is null then
    select bd.id into v_bed
      from public.beds bd join public.rooms r on r.id = bd.room_id
     where r.pg_id = b.pg_id and r.sharing = b.sharing and r.ac = b.ac and bd.tenant_id is null
       and not exists (
         select 1 from public.bookings o
          where o.bed_id = bd.id and o.id <> b.id and o.status = 'token_paid' and o.held_until >= public.today()
       )
     order by r.number, bd.label
     limit 1
       for update of bd skip locked;
  end if;

  update public.bookings
     set status = 'token_paid',
         token_amount = p_amount,
         token_paid_at = coalesce(token_paid_at, now()),
         bed_id = v_bed,
         held_until = p_held_until
   where id = b.id;
  return v_bed;
end;
$$;
revoke execute on function public.hold_bed(uuid, numeric, date) from public, anon, authenticated;
grant execute on function public.hold_bed(uuid, numeric, date) to service_role;

-- ================================================================ 2. current members only

-- Staff, or a tenant who still lives here. People who left keep access to their own bills only.
create function public.app_is_current() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff()
      or exists (select 1 from public.tenants where profile_id = auth.uid() and status = 'active')
$$;

drop policy "members read menu" on public.food_menu;
create policy "current members read menu" on public.food_menu
  for select to authenticated using (pg_id = public.app_pg() and public.app_is_current());

drop policy "members read announcements" on public.announcements;
create policy "current members read announcements" on public.announcements
  for select to authenticated using (pg_id = public.app_pg() and public.app_is_current());

-- tenants see only the bed they sleep in (this also limits what Realtime sends them)
drop policy "members read beds" on public.beds;
create policy "staff read beds, tenant reads own" on public.beds
  for select to authenticated
  using (
    tenant_id = public.app_tenant_id()
    or (public.is_staff() and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()))
  );

-- ================================================================ 3. settlement checked in the database

-- The figures a settlement must have, worked out from the bills the same way the app does
-- (lib/settlement.ts computeSettlement and billFigures).
create function public.settlement_figures(p_tenant uuid, p_waived boolean, p_other jsonb)
returns table (short_notice_amount numeric, unpaid_dues numeric, unbilled_electricity numeric, rent_credit numeric, refund numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.deposit_settlements;
  t public.tenants;
  v_short numeric;
  v_due numeric;
  v_unbilled numeric;
  v_credit numeric;
  v_other numeric;
begin
  select * into s from public.deposit_settlements where tenant_id = p_tenant;
  select * into t from public.tenants where id = p_tenant;
  if s.id is null or t.id is null then raise exception 'settlement not found'; end if;

  v_short := case when coalesce(p_waived, false) and s.short_notice_days > 0 then 0
                  else round(s.short_notice_days * s.monthly_rent / 30.0, 2) end;

  select coalesce(sum(greatest(0, o.left_to_pay)), 0),
         coalesce(sum(greatest(0, -o.left_to_pay)), 0)
    into v_due, v_credit
    from (select i.total - coalesce((select sum(p.amount) from public.payments p
                                      where p.invoice_id = i.id and p.status = 'captured'), 0) as left_to_pay
            from public.invoices i where i.tenant_id = p_tenant and i.status = 'due') o;

  -- rent already paid for days after leaving comes back
  v_credit := v_credit + coalesce((
    select sum(i.rent_amount - least(i.rent_amount,
             round(t.monthly_rent * public.stay_days(i.month, t.move_in, t.move_out) / public.days_in_month(i.month), 2)))
      from public.invoices i where i.tenant_id = p_tenant and i.status = 'paid'), 0);

  v_unbilled := greatest(0,
    coalesce((select sum(amount) from public.electricity_charges where tenant_id = p_tenant), 0)
    - coalesce((select sum(electricity_amount) from public.invoices where tenant_id = p_tenant), 0));

  select coalesce(sum((d ->> 'amount')::numeric), 0) into v_other from jsonb_array_elements(coalesce(p_other, '[]'::jsonb)) d;

  return query select v_short, round(v_due, 2), round(v_unbilled, 2), round(v_credit, 2),
    round(s.deposit - s.maintenance_fee - (v_short + v_due + v_unbilled + v_other) + v_credit, 2);
end;
$$;
revoke execute on function public.settlement_figures(uuid, boolean, jsonb) from public, anon, authenticated;

-- Lock in the settlement. Every figure the app sends must match the database's own sums
-- (a cent of rounding is allowed); the database's figures are what get stored.
create or replace function public.finalise_settlement(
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
  f record;
begin
  select * into s from public.deposit_settlements where tenant_id = p_tenant for update;
  if not found or not public.is_staff() or s.pg_id is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;
  if s.status <> 'pending' then raise exception 'This settlement is already finalised'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_other, '[]'::jsonb)) d
              where coalesce((d ->> 'amount')::numeric, 0) <= 0 or coalesce(trim(d ->> 'label'), '') = '') then
    raise exception 'Every deduction needs a description and an amount';
  end if;

  select * into f from public.settlement_figures(p_tenant, p_waived, p_other);
  if abs(f.unpaid_dues - p_unpaid_dues) > 0.01 then
    raise exception 'The bills changed while this page was open. Reload and check again.';
  end if;
  if abs(f.short_notice_amount - p_short_notice_amount) > 0.01
     or abs(f.unbilled_electricity - p_unbilled_electricity) > 0.01
     or abs(f.rent_credit - p_rent_credit) > 0.01
     or abs(f.refund - p_refund) > 0.01 then
    raise exception 'The settlement figures do not add up. Reload and check again.';
  end if;

  insert into public.payments (invoice_id, amount, status, method, paid_at)
  select id, public.invoice_outstanding(id), 'captured', 'deposit', now()
    from public.invoices where tenant_id = p_tenant and status = 'due' and public.invoice_outstanding(id) > 0;
  update public.invoices set status = 'paid', paid_at = now() where tenant_id = p_tenant and status = 'due';

  update public.deposit_settlements
     set short_notice_amount = f.short_notice_amount,
         short_notice_waived = coalesce(p_waived, false) and s.short_notice_days > 0,
         unpaid_dues = f.unpaid_dues,
         unbilled_electricity = f.unbilled_electricity,
         rent_credit = f.rent_credit,
         other_deductions = coalesce(p_other, '[]'::jsonb),
         refund_amount = f.refund,
         status = 'finalised',
         finalised_at = now()
   where id = s.id;
end;
$$;

-- ================================================================ 4. helpers once per query

-- Wrapping a helper call in (select ...) lets Postgres run it once per query instead of once
-- per row. Same rules, same results; every public policy is rewritten in place.
do $$
declare
  p record;
  helpers constant text := '(public\.)?(app_pg|is_staff|app_role|app_tenant_id|app_is_current)\(\)';
  q text;
  c text;
  stmt text;
begin
  for p in select policyname, tablename, qual, with_check from pg_policies where schemaname = 'public' loop
    q := case when p.qual is null then null else regexp_replace(p.qual, helpers, '(select public.\2())', 'g') end;
    c := case when p.with_check is null then null else regexp_replace(p.with_check, helpers, '(select public.\2())', 'g') end;
    if q is not distinct from p.qual and c is not distinct from p.with_check then continue; end if;
    stmt := format('alter policy %I on public.%I', p.policyname, p.tablename);
    if q is not null then stmt := stmt || format(' using (%s)', q); end if;
    if c is not null then stmt := stmt || format(' with check (%s)', c); end if;
    execute stmt;
  end loop;
end $$;

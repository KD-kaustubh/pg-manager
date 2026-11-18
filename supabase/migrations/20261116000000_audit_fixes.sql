-- Fixes from the 2026-11-16 security and code audits.
-- 1. Bills follow the actual check-out, not a notice the tenant can withdraw.
-- 2. Payments: partial and cash/UPI payments; a bill is paid only when fully covered.
-- 3. Links between records must stay inside one PG; storage paths must stay in their PG.
-- 4. Signed-in users can only write the columns the app needs; managers lose owner powers.
-- 5. Defaults, indexes and public-form limits.

-- ================================================================ 1. bill by check-out, not notice

-- Days stayed for billing use the real check-out date only. A last day the tenant
-- announced (and can still cancel) never discounts a bill.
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
    cross join lateral (select public.stay_days(r.month, t.move_in, t.move_out) as days) d
   where t.room_id = r.room_id and t.pg_id = v_pg and d.days > 0;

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
          cross join lateral (select public.stay_days(r.month, t.move_in, t.move_out)::bigint as days) d
         where t.room_id = r.room_id and t.pg_id = v_pg and d.days > 0
      ) s;
  end if;

  update public.meter_readings
     set occupants = v_n, total_amount = v_total / 100.0
   where id = r.id;

  perform public.refresh_invoice_electricity(v_pg, r.month);
  return v_n;
end;
$$;

create or replace function public.generate_monthly_invoices(p_month date) returns int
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
    cross join lateral (select public.stay_days(v_month, t.move_in, t.move_out) as days) d
   where t.pg_id = v_pg and d.days > 0
  on conflict (tenant_id, month) do nothing;
  get diagnostics v_count = row_count;

  perform public.refresh_invoice_electricity(v_pg, v_month);
  return v_count;
end;
$$;

-- Called at check-out: unpaid bills are corrected to the days actually stayed,
-- and unpaid bills for months after the check-out are removed.
create or replace function public.recalc_invoice_rent(p_tenant uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.invoices i
   using public.tenants t
   where t.id = p_tenant and i.tenant_id = t.id and i.status = 'due'
     and public.stay_days(i.month, t.move_in, t.move_out) = 0
     and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status = 'captured');

  update public.invoices i
     set rent_amount = round(
           t.monthly_rent * public.stay_days(i.month, t.move_in, t.move_out) / public.days_in_month(i.month), 2)
    from public.tenants t
   where t.id = p_tenant and i.tenant_id = t.id and i.status = 'due';
end;
$$;
revoke execute on function public.recalc_invoice_rent(uuid) from public, anon, authenticated;

-- Notice only records the planned last day; it no longer touches any bill.
create or replace function public.give_notice(p_last_day date) returns void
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
end;
$$;

create or replace function public.cancel_notice() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid;
begin
  select id into v_tenant from public.tenants where profile_id = auth.uid() and status = 'active';
  if v_tenant is null then raise exception 'not allowed'; end if;
  update public.tenants set last_day = null, notice_given_on = null where id = v_tenant;
end;
$$;

create or replace function public.give_notice_for(p_tenant uuid, p_last_day date) returns void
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
end;
$$;

-- Check-out also creates the final month's bill if it was never generated,
-- so the last days of rent are always billed (and settled from the deposit).
create or replace function public.check_out(p_tenant uuid, p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t public.tenants;
  v_required int;
  v_given int;
  v_due int;
  v_month date := date_trunc('month', p_date)::date;
  v_id uuid;
begin
  select * into t from public.tenants where id = p_tenant and status = 'active' for update;
  if not found or not public.is_staff() or t.pg_id is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;
  if p_date > public.today() then raise exception 'The check-out date cannot be in the future'; end if;
  if p_date < t.move_in then raise exception 'The check-out date is before the move-in date'; end if;

  select notice_days, due_day into v_required, v_due from public.pgs where id = t.pg_id;
  v_given := greatest(0, p_date - coalesce(t.notice_given_on, p_date));

  update public.tenants
     set status = 'left', move_out = p_date, last_day = p_date,
         notice_given_on = coalesce(notice_given_on, p_date)
   where id = p_tenant;
  update public.beds set tenant_id = null where tenant_id = p_tenant;

  insert into public.invoices (pg_id, tenant_id, month, rent_amount, due_date)
  values (t.pg_id, p_tenant, v_month, t.monthly_rent, greatest(v_month + (v_due - 1), t.move_in))
  on conflict (tenant_id, month) do nothing;

  perform public.recalc_invoice_rent(p_tenant);
  -- readings already split for these months counted the leaver for the whole month
  perform public.split_electricity(id) from public.meter_readings where room_id = t.room_id and month >= v_month;
  perform public.refresh_invoice_electricity(t.pg_id, v_month);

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

-- ================================================================ 2. payments

alter table public.payments
  add column reference text check (reference is null or char_length(reference) <= 80),
  drop constraint payments_method_check,
  add constraint payments_method_check check (method in ('razorpay', 'deposit', 'cash', 'upi'));

-- What is still owed on a bill. Runs as the caller, so row level security applies.
create function public.invoice_outstanding(p_invoice uuid) returns numeric
language sql stable set search_path = public as $$
  select i.total - coalesce((select sum(p.amount) from public.payments p
                              where p.invoice_id = i.id and p.status = 'captured'), 0)
    from public.invoices i where i.id = p_invoice
$$;

-- Mark a bill paid once its captured payments cover the total. Returns what is still owed
-- (negative means it was overpaid). Used by the payment webhook/callback with the service role.
create function public.settle_invoice(p_invoice uuid) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  v_left numeric;
begin
  select i.total - coalesce((select sum(p.amount) from public.payments p
                              where p.invoice_id = i.id and p.status = 'captured'), 0)
    into v_left from public.invoices i where i.id = p_invoice for update;
  if v_left is null then raise exception 'bill not found'; end if;
  if v_left <= 0 then
    update public.invoices set status = 'paid', paid_at = coalesce(paid_at, now()) where id = p_invoice and status = 'due';
  end if;
  return v_left;
end;
$$;
revoke execute on function public.settle_invoice(uuid) from public, anon, authenticated;
grant execute on function public.settle_invoice(uuid) to service_role;

-- Staff record rent paid in cash or straight to the owner's UPI. Part payments are allowed.
create function public.record_payment(p_invoice uuid, p_amount numeric, p_method text, p_reference text)
returns numeric
language plpgsql security definer set search_path = public as $$
declare
  i public.invoices;
  v_left numeric;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found or not public.is_staff() or i.pg_id is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;
  if i.status <> 'due' then raise exception 'This bill is already paid'; end if;
  if p_method not in ('cash', 'upi') then raise exception 'Choose cash or UPI'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount received'; end if;

  v_left := i.total - coalesce((select sum(amount) from public.payments where invoice_id = i.id and status = 'captured'), 0);
  if round(p_amount, 2) > v_left then raise exception 'That is more than the % still owed on this bill', v_left; end if;

  insert into public.payments (invoice_id, amount, status, method, reference, paid_at)
  values (i.id, round(p_amount, 2), 'captured', p_method, nullif(trim(p_reference), ''), now());
  return public.settle_invoice(i.id);
end;
$$;
revoke execute on function public.record_payment(uuid, numeric, text, text) from public, anon;
grant execute on function public.record_payment(uuid, numeric, text, text) to authenticated;

-- Settlement pays what is still owed on each bill from the deposit (not the full total again).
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
  v_due numeric;
begin
  select * into s from public.deposit_settlements where tenant_id = p_tenant for update;
  if not found or not public.is_staff() or s.pg_id is distinct from public.app_pg() then
    raise exception 'not allowed';
  end if;
  if s.status <> 'pending' then raise exception 'This settlement is already finalised'; end if;

  -- an overpaid bill counts as nothing owed here; the app refunds the extra as rent credit
  select coalesce(sum(greatest(0, public.invoice_outstanding(id))), 0) into v_due
    from public.invoices where tenant_id = p_tenant and status = 'due';
  if v_due <> p_unpaid_dues then
    raise exception 'The bills changed while this page was open. Reload and check again.';
  end if;

  insert into public.payments (invoice_id, amount, status, method, paid_at)
  select id, public.invoice_outstanding(id), 'captured', 'deposit', now()
    from public.invoices where tenant_id = p_tenant and status = 'due' and public.invoice_outstanding(id) > 0;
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

-- ================================================================ 3. links stay inside one PG

create function public.enforce_same_pg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'tenants' then
    if new.room_id is not null and not exists (select 1 from public.rooms where id = new.room_id and pg_id = new.pg_id) then
      raise exception 'That room belongs to another PG';
    end if;
    if new.profile_id is not null and not exists (select 1 from public.profiles where id = new.profile_id and pg_id = new.pg_id) then
      raise exception 'That login belongs to another PG';
    end if;
  elsif tg_table_name = 'beds' then
    if new.tenant_id is not null and not exists (
      select 1 from public.tenants t join public.rooms r on r.id = new.room_id where t.id = new.tenant_id and t.pg_id = r.pg_id
    ) then
      raise exception 'That tenant belongs to another PG';
    end if;
  elsif tg_table_name = 'bookings' then
    if new.bed_id is not null and not exists (
      select 1 from public.beds b join public.rooms r on r.id = b.room_id where b.id = new.bed_id and r.pg_id = new.pg_id
    ) then
      raise exception 'That bed belongs to another PG';
    end if;
    if new.tenant_id is not null and not exists (select 1 from public.tenants where id = new.tenant_id and pg_id = new.pg_id) then
      raise exception 'That tenant belongs to another PG';
    end if;
  elsif tg_table_name = 'complaints' then
    if not exists (select 1 from public.tenants where id = new.tenant_id and pg_id = new.pg_id) then
      raise exception 'That tenant belongs to another PG';
    end if;
    if new.room_id is not null and not exists (select 1 from public.rooms where id = new.room_id and pg_id = new.pg_id) then
      raise exception 'That room belongs to another PG';
    end if;
  elsif tg_table_name = 'meter_readings' then
    -- a stored photo must sit under <pg>/<room>/ and never climb out with '..'
    if new.photo_path is not null and (
      new.photo_path like '%..%'
      or new.photo_path not like (select pg_id::text from public.rooms where id = new.room_id) || '/' || new.room_id::text || '/%'
    ) then
      raise exception 'That photo is not one stored for this room';
    end if;
  end if;
  return new;
end;
$$;

create trigger tenants_same_pg before insert or update of room_id, profile_id, pg_id on public.tenants
  for each row execute function public.enforce_same_pg();
create trigger beds_same_pg before insert or update of tenant_id, room_id on public.beds
  for each row execute function public.enforce_same_pg();
create trigger bookings_same_pg before insert or update of bed_id, tenant_id, pg_id on public.bookings
  for each row execute function public.enforce_same_pg();
create trigger complaints_same_pg before insert or update of tenant_id, room_id, pg_id on public.complaints
  for each row execute function public.enforce_same_pg();
create trigger meter_readings_photo_in_room before insert or update of photo_path, room_id on public.meter_readings
  for each row execute function public.enforce_same_pg();

alter table public.expenses add constraint expenses_receipt_in_pg
  check (receipt_path is null or (receipt_path like pg_id::text || '/%' and receipt_path not like '%..%'));

-- ================================================================ 4. what signed-in users may write

-- tenants: staff may only mark a deposit received/refunded; everything else goes through
-- server code or checked functions. Nobody deletes tenants (that would erase money history).
drop policy "staff write tenants" on public.tenants;
create policy "staff update tenant deposit" on public.tenants
  for update to authenticated
  using (public.is_staff() and pg_id = public.app_pg())
  with check (public.is_staff() and pg_id = public.app_pg());
revoke insert, update, delete on public.tenants from anon, authenticated;
grant update (deposit_status) on public.tenants to authenticated;

-- rooms and beds are owner-only, as on the Rooms screen
drop policy "staff write rooms" on public.rooms;
create policy "owner writes rooms" on public.rooms
  for all to authenticated
  using (public.app_role() = 'owner' and pg_id = public.app_pg())
  with check (public.app_role() = 'owner' and pg_id = public.app_pg());
drop policy "staff write beds" on public.beds;
create policy "owner writes beds" on public.beds
  for all to authenticated
  using (public.app_role() = 'owner' and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()))
  with check (public.app_role() = 'owner' and exists (select 1 from public.rooms r where r.id = room_id and r.pg_id = public.app_pg()));

-- a room with billing history, or a bed with someone in it, cannot be deleted by anyone
create function public.protect_history() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'rooms' and exists (select 1 from public.meter_readings where room_id = old.id) then
    raise exception 'This room has electricity billing history, so it cannot be deleted';
  end if;
  if tg_table_name = 'beds' and old.tenant_id is not null then
    raise exception 'Someone sleeps in this bed';
  end if;
  return old;
end;
$$;
create trigger rooms_protect_history before delete on public.rooms for each row execute function public.protect_history();
create trigger beds_protect_history before delete on public.beds for each row execute function public.protect_history();

-- readings are saved and corrected, never deleted: that would erase the electricity charged from them
revoke delete on public.meter_readings from anon, authenticated;

-- money tables: written only by server code and checked functions
revoke insert, update, delete on public.invoices, public.payments, public.electricity_charges from anon, authenticated;

-- settlements: staff may only mark a finalised settlement refunded
drop policy "staff update settlements" on public.deposit_settlements;
create policy "staff mark settlement refunded" on public.deposit_settlements
  for update to authenticated
  using (public.is_staff() and pg_id = public.app_pg() and status = 'finalised')
  with check (public.is_staff() and pg_id = public.app_pg() and status = 'refunded');
revoke insert, update, delete on public.deposit_settlements from anon, authenticated;
grant update (status, refunded_at, refund_ref) on public.deposit_settlements to authenticated;

-- bookings: staff move a lead along; the held bed is set only by the payment code
revoke insert, update, delete on public.bookings from anon, authenticated;
grant update (status, tenant_id, held_until) on public.bookings to authenticated;

-- complaints: staff change status only
revoke update, delete on public.complaints from anon, authenticated;
grant update (status) on public.complaints to authenticated;

-- notifications: users may only mark their own as read
revoke insert, update, delete on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- no longer used by any policy
drop function public.app_room_id();

-- ================================================================ 5. defaults, indexes, public-form limits

create function public.seed_rate_card() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.rate_card (pg_id, sharing, ac, monthly_rent)
  select new.id, d.sharing, d.ac, d.rent
    from (values (1, false, 13000), (1, true, 16500), (2, false, 9000), (2, true, 11000), (3, false, 7800),
                 (3, true, 9500), (4, false, 7000), (4, true, 8500), (5, false, 6200), (5, true, 7500)) d(sharing, ac, rent)
  on conflict do nothing;
  return new;
end;
$$;
create trigger pgs_seed_rate_card after insert on public.pgs for each row execute function public.seed_rate_card();

insert into public.rate_card (pg_id, sharing, ac, monthly_rent)
select p.id, d.sharing, d.ac, d.rent
  from public.pgs p
  cross join (values (1, false, 13000), (1, true, 16500), (2, false, 9000), (2, true, 11000), (3, false, 7800),
                     (3, true, 9500), (4, false, 7000), (4, true, 8500), (5, false, 6200), (5, true, 7500)) d(sharing, ac, rent)
on conflict do nothing;

create index on public.electricity_charges (tenant_id);
create index on public.bookings (bed_id) where status = 'token_paid';
create index on public.invoices (status, due_date);

-- public booking form: count requests per visitor and per PG, not per typed phone number
alter table public.bookings add column client_key text;
create index on public.bookings (client_key, created_at);
create index on public.bookings (pg_id, created_at);
